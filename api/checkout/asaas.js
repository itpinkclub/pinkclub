const crypto = require("node:crypto");
const { quote } = require("../../lib/shared/shipping");
const { getAdminDb } = require("../../lib/shared/firebase-admin");

const API = "https://api-sandbox.asaas.com/v3";
const ORDERS = "itpinkclub_pedidos_sandbox";
const money = value => Math.round(Number(value) * 100) / 100;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function asaas(path, method = "GET", body) {
  const token = process.env.ASAAS_API_KEY || "";
  if (!token) throw Object.assign(new Error("Configure ASAAS_API_KEY no Preview da Vercel."), { status: 503 });
  const response = await fetch(API + path, {
    method,
    headers: { access_token: token, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(data.errors) ? data.errors.map(e => e.description || e.code).filter(Boolean).join("; ") : "";
    console.error("[asaas] api_rejected", { path, status: response.status, codes: (data.errors || []).map(e => String(e.code || "").slice(0, 60)) });
    throw Object.assign(new Error(message || "O Asaas não conseguiu processar a cobrança de teste."), { status: response.status >= 500 ? 502 : 400 });
  }
  return data;
}

function validate(req) {
  const body = req.body || {}, items = body.items, buyer = body.buyer || {};
  if (!Array.isArray(items) || !items.length || items.length > 20) throw Object.assign(new Error("Carrinho inválido."), { status: 400 });
  const name = String(buyer.name || "").trim().slice(0, 100);
  const email = String(buyer.email || "").trim().toLowerCase().slice(0, 150);
  const phone = String(buyer.phone || "").replace(/\D/g, "");
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(new Error("Informe nome e e-mail válidos."), { status: 400 });
  if (!/^\d{10,11}$/.test(phone)) throw Object.assign(new Error("Informe telefone com DDD."), { status: 400 });
  const input = body.address || {};
  const address = Object.fromEntries(["street","number","complement","district","city","state"].map(k => [k, String(input[k] || "").trim().slice(0, 120)]));
  address.state = address.state.toUpperCase();
  const states = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
  if (!address.street || !address.number || !address.district || !address.city || !states.has(address.state)) throw Object.assign(new Error("Confira rua, número, bairro, cidade e UF do endereço."), { status: 400 });
  const normalized = [], seen = new Set();
  for (const item of items) {
    const id = String(item && item.id || "").trim(), quantity = Number(item && item.quantity);
    if (!id || id.length > 150 || id.includes("/") || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || seen.has(id)) throw Object.assign(new Error("Há um produto ou quantidade inválida no carrinho."), { status: 400 });
    seen.add(id); normalized.push({ id, quantity });
  }
  return { name, email, phone, address, normalized, body };
}

async function createCharge(req, res, billingType) {
  if (!process.env.ASAAS_API_KEY) return res.status(503).json({ error: "Configure ASAAS_API_KEY no ambiente Preview." });
  const { name, email, phone, address, normalized, body } = validate(req);
  const db = getAdminDb(), products = [];
  let subtotal = 0;
  for (const item of normalized) {
    const snap = await db.collection("itpinkclub_catalogo").doc(item.id).get();
    if (!snap.exists) return res.status(409).json({ error: "Um produto do carrinho não está mais disponível." });
    const product = snap.data(), price = money(product.preco), stock = Math.max(0, Number(product.estoque || 0));
    if (product.ativo === false || !Number.isFinite(price) || price <= 0 || stock < item.quantity) return res.status(409).json({ error: "Estoque insuficiente ou produto indisponível: " + String(product.nome || "Produto").slice(0, 80) });
    subtotal += price * item.quantity;
    products.push({ id: item.id, title: String(product.nome || "Produto").slice(0, 120), quantity: item.quantity, unit_price: price });
  }
  const requested = body.shipping || {}, quoted = await quote(normalized, requested.cep);
  const rate = quoted.rates.find(r => r.id === String(requested.id || ""));
  if (!rate || rate.price !== Number(requested.price) || quoted.subtotal !== money(subtotal) || quoted.subtotal !== Number(requested.subtotal)) return res.status(409).json({ error: "O valor dos produtos ou do frete mudou. Calcule novamente antes de pagar." });

  const orderId = crypto.randomUUID(), amount = money(subtotal + rate.price), now = new Date().toISOString();
  const orderRef = db.collection(ORDERS).doc(orderId);
  await orderRef.create({
    status: "pending", environment: "sandbox", provider: "asaas", payment_method: billingType === "PIX" ? "pix" : "card",
    buyer: { name, email, phone }, items: normalized, item_snapshot: products,
    shipping: { ...rate, cep: quoted.cep, address, provisional: quoted.provisional, environment: "sandbox" },
    amount, created_at: now, updated_at: now
  });

  try {
    const customer = await asaas("/customers", "POST", {
      name, email, phone, mobilePhone: phone, externalReference: orderId,
      ...(address.street ? { address: address.street, addressNumber: address.number, complement: address.complement || undefined, province: address.district, postalCode: String(requested.cep || quoted.cep).replace(/\D/g, "") } : {})
    });
    const payment = await asaas("/payments", "POST", {
      customer: customer.id, billingType, value: amount, dueDate: today(),
      description: "Pedido It Pink Club", externalReference: orderId
    });
    await orderRef.update({
      asaas_customer_id: String(customer.id), asaas_payment_id: String(payment.id),
      payment_status: String(payment.status || "PENDING"), invoice_url: String(payment.invoiceUrl || ""),
      updated_at: new Date().toISOString()
    });
    if (billingType === "CREDIT_CARD") {
      if (!payment.invoiceUrl) throw new Error("O Asaas não retornou o link seguro para pagamento com cartão.");
      return res.status(200).json({ environment: "sandbox", order_id: orderId, checkout_url: payment.invoiceUrl });
    }
    const qr = await asaas("/payments/" + encodeURIComponent(payment.id) + "/pixQrCode");
    await orderRef.update({ pix_expiration: String(qr.expirationDate || ""), updated_at: new Date().toISOString() });
    return res.status(200).json({
      environment: "sandbox", order_id: orderId, status: String(payment.status || "PENDING"),
      qr_code: String(qr.payload || ""), qr_code_base64: String(qr.encodedImage || "")
    });
  } catch (error) {
    await orderRef.update({ status: "creation_error", payment_error: String(error.message || "error").slice(0, 300), updated_at: new Date().toISOString() }).catch(() => {});
    throw error;
  }
}

async function paymentStatus(req, res) {
  const orderId = String(req.body && req.body.order_id || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return res.status(400).json({ error: "Pedido inválido." });
  const db = getAdminDb(), ref = db.collection(ORDERS).doc(orderId), snap = await ref.get();
  if (!snap.exists) return res.status(404).json({ error: "Pedido não encontrado." });
  const order = snap.data();
  if (order.provider !== "asaas" || order.environment !== "sandbox" || !order.asaas_payment_id) return res.status(403).json({ error: "Este pedido não pertence ao Asaas Sandbox." });
  const payment = await asaas("/payments/" + encodeURIComponent(order.asaas_payment_id));
  if (String(payment.externalReference || "") !== orderId || money(payment.value) !== money(order.amount)) return res.status(409).json({ error: "A cobrança consultada não corresponde ao pedido." });
  const status = String(payment.status || "PENDING");
  if (["CONFIRMED", "RECEIVED"].includes(status)) await ref.update({ status: "paid", payment_status: status, paid_at: order.paid_at || new Date().toISOString(), updated_at: new Date().toISOString() });
  else await ref.update({ payment_status: status, updated_at: new Date().toISOString() });
  let qr = {};
  if (order.payment_method === "pix" && !["CONFIRMED","RECEIVED","OVERDUE","REFUNDED","DELETED"].includes(status)) qr = await asaas("/payments/" + encodeURIComponent(order.asaas_payment_id) + "/pixQrCode");
  return res.status(200).json({
    status: ["CONFIRMED","RECEIVED"].includes(status) ? "approved" : status.toLowerCase(),
    payment_status: status, qr_code: String(qr.payload || ""), qr_code_base64: String(qr.encodedImage || ""),
    message: ["CONFIRMED","RECEIVED"].includes(status) ? "Pagamento confirmado! Seu pedido foi aprovado." : "Aguardando confirmação do pagamento."
  });
}

async function webhook(req, res) {
  const expected = process.env.ASAAS_WEBHOOK_TOKEN || "";
  const received = String(req.headers["asaas-access-token"] || "");
  if (!expected || !received || received.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return res.status(401).json({ error: "Webhook não autorizado." });
  const event = req.body || {}, payment = event.payment || {};
  const orderId = String(payment.externalReference || "");
  if (!/^[0-9a-f-]{36}$/i.test(orderId) || !payment.id) return res.status(200).json({ received: true, ignored: true });
  const db = getAdminDb(), ref = db.collection(ORDERS).doc(orderId), snap = await ref.get();
  if (!snap.exists) return res.status(200).json({ received: true, ignored: true });
  const order = snap.data();
  if (order.provider !== "asaas" || order.environment !== "sandbox" || money(payment.value) !== money(order.amount)) return res.status(403).json({ error: "Cobrança não corresponde ao pedido." });
  const status = String(payment.status || "");
  const update = { asaas_payment_id: String(payment.id), payment_status: status, updated_at: new Date().toISOString() };
  if (["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(String(event.event || "")) || ["CONFIRMED","RECEIVED"].includes(status)) { update.status = "paid"; update.paid_at = new Date().toISOString(); }
  else if (["PAYMENT_OVERDUE","PAYMENT_DELETED","PAYMENT_REFUNDED"].includes(String(event.event || ""))) update.status = status.toLowerCase();
  await ref.update(update);
  return res.status(200).json({ received: true });
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).end(); }
  try {
    const action = String(req.body && req.body.action || "");
    if (action === "webhook") return await webhook(req, res);
    if (action === "pix_create") return await createCharge(req, res, "PIX");
    if (action === "card_create") return await createCharge(req, res, "CREDIT_CARD");
    if (action === "payment_status") return await paymentStatus(req, res);
    return res.status(400).json({ error: "Ação de pagamento inválida." });
  } catch (error) {
    console.error("[asaas] checkout_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error", status: error.status || 500 });
    return res.status(error.status || 500).json({ error: error.message || "Não foi possível processar o pagamento no Asaas Sandbox." });
  }
};
