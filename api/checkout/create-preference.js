const crypto = require("node:crypto");
const { quote, sandbox } = require("../../lib/shared/shipping");
const { getAdminDb } = require("../../lib/shared/firebase-admin");

const MP_API = "https://api.mercadopago.com";
const CATALOG = "itpinkclub_catalogo";
const ORDERS = "itpinkclub_pedidos_sandbox";
const money = value => Math.round(Number(value) * 100) / 100;

async function paymentMethods(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método não permitido." });
  }

  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!token || !sandbox()) {
    return res.status(503).json({
      environment: "sandbox",
      error: "Diagnóstico disponível somente no Preview de testes da branch autorizada."
    });
  }

  try {
    const response = await fetch(MP_API + "/v1/payment_methods", {
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json"
      }
    });
    const methods = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(methods)) {
      console.error("[checkout] payment_methods_lookup_failed", { status: response.status });
      return res.status(502).json({
        environment: "sandbox",
        error: "Não foi possível consultar os meios de pagamento do Mercado Pago.",
        upstream_status: response.status
      });
    }

    const summarized = methods.map(method => ({
      id: String(method.id || ""),
      name: String(method.name || ""),
      payment_type_id: String(method.payment_type_id || ""),
      status: String(method.status || "unknown")
    }));
    const bankTransfers = summarized.filter(method =>
      method.payment_type_id.toLowerCase() === "bank_transfer"
    );
    const pix = summarized.find(method =>
      method.id.toLowerCase() === "pix" ||
      (method.payment_type_id.toLowerCase() === "bank_transfer" &&
       method.id.toLowerCase().includes("pix"))
    );
    return res.status(200).json({
      environment: "sandbox",
      total_methods: summarized.length,
      payment_methods: summarized,
      bank_transfer_methods: bankTransfers,
      pix: pix ? {
        id: pix.id,
        payment_type_id: pix.payment_type_id,
        status: pix.status,
        available: pix.status.toLowerCase() === "active"
      } : {
        id: "pix",
        payment_type_id: "bank_transfer",
        status: "not_returned",
        available: false
      },
      checked_at: new Date().toISOString()
    });
  } catch (error) {
    console.error("[checkout] payment_methods_lookup_failed", {
      type: error && error.name ? String(error.name).slice(0, 60) : "Error"
    });
    return res.status(500).json({
      environment: "sandbox",
      error: "Falha ao consultar os meios de pagamento."
    });
  }
}


async function createPix(req, res) {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!token || !sandbox()) return res.status(503).json({ environment: "sandbox", error: "Pix disponível somente no Preview de testes da branch autorizada." });
  const body = req.body || {}, items = body.items, buyer = body.buyer || {};
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) return res.status(400).json({ error: "Carrinho inválido." });
  const name = String(buyer.name || "").trim().slice(0, 100);
  const email = String(buyer.email || "").trim().toLowerCase().slice(0, 150);
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Informe nome e e-mail válidos." });
  const phone = String(buyer.phone || "").replace(/\D/g, "");
  const inputAddress = body.address || {};
  const limits = { street: 120, number: 20, complement: 80, district: 80, city: 80, state: 2 };
  const address = Object.fromEntries(Object.entries(limits).map(([key, max]) => [key, String(inputAddress[key] || "").trim().slice(0, max)]));
  address.state = address.state.toUpperCase();
  const states = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
  const missing = [];
  if (!/^\d{10,11}$/.test(phone)) missing.push("telefone com DDD");
  if (!address.street) missing.push("rua/avenida");
  if (!address.number) missing.push("número");
  if (!address.district) missing.push("bairro");
  if (!address.city) missing.push("cidade");
  if (!states.has(address.state)) missing.push("UF");
  if (missing.length) return res.status(400).json({
    error: "Confira estes dados antes de gerar o Pix: " + missing.join(", ") + ".",
    fields: missing
  });
  const normalized = [], seen = new Set();
  for (const item of items) {
    const id = String(item && item.id || "").trim(), quantity = Number(item && item.quantity);
    if (!id || id.length > 150 || id.includes("/") || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || seen.has(id)) {
      return res.status(400).json({ error: "Há um produto ou quantidade inválida no carrinho." });
    }
    seen.add(id); normalized.push({ id, quantity });
  }
  try {
    const db = getAdminDb(), products = [];
    let subtotal = 0;
    for (const item of normalized) {
      const snap = await db.collection(CATALOG).doc(item.id).get();
      if (!snap.exists) return res.status(409).json({ error: "Um produto do carrinho não está mais disponível." });
      const product = snap.data(), price = money(product.preco), stock = Math.max(0, Number(product.estoque || 0));
      if (product.ativo === false || !Number.isFinite(price) || price <= 0 || stock < item.quantity) {
        return res.status(409).json({ error: "Estoque insuficiente ou produto indisponível: " + String(product.nome || "Produto").slice(0, 80) });
      }
      subtotal += price * item.quantity;
      products.push({ id: item.id, title: String(product.nome || "Produto").slice(0, 120), quantity: item.quantity, unit_price: price, currency_id: "BRL" });
    }
    const requested = body.shipping || {}, quoted = await quote(normalized, requested.cep);
    const rate = quoted.rates.find(r => r.id === String(requested.id || ""));
    if (!rate || rate.price !== Number(requested.price) || quoted.subtotal !== money(subtotal) || quoted.subtotal !== Number(requested.subtotal)) {
      return res.status(409).json({ error: "O valor dos produtos ou do frete mudou. Calcule novamente antes de pagar." });
    }
    const amount = money(subtotal + rate.price), orderId = crypto.randomUUID(), now = new Date().toISOString();
    const orderRef = db.collection(ORDERS).doc(orderId);
    await orderRef.create({
      status: "pending", environment: "sandbox", payment_method: "pix",
      buyer: { name, email, phone }, items: normalized, item_snapshot: products,
      shipping: { ...rate, cep: quoted.cep, address, provisional: quoted.provisional, environment: "sandbox" },
      amount, created_at: now, updated_at: now
    });
    const mpResponse = await fetch(MP_API + "/v1/orders", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, Accept: "application/json", "Content-Type": "application/json", "X-Idempotency-Key": orderId },
      body: JSON.stringify({
        type: "online", total_amount: amount.toFixed(2), external_reference: orderId,
        processing_mode: "automatic", description: "Pedido It Pink Club",
        config: { location: { state_id: "BR-" + address.state } },
        transactions: { payments: [{ amount: amount.toFixed(2), payment_method: { id: "pix", type: "bank_transfer" }, expiration_time: "PT30M" }] },
        payer: { email }
      })
    });
    const result = await mpResponse.json().catch(() => ({}));
    if (!mpResponse.ok || !result.id) {
      await orderRef.update({ status: "pix_creation_error", updated_at: new Date().toISOString() });
      console.error("[checkout] pix_order_rejected", { status: mpResponse.status });
      return res.status(502).json({ error: "O Mercado Pago não conseguiu gerar o Pix de teste. Tente novamente." });
    }
    const payment = result.transactions?.payments?.[0] || {}, method = payment.payment_method || {};
    await orderRef.update({
      mp_order_id: String(result.id), payment_id: String(payment.id || ""),
      payment_status: String(payment.status || result.status || "created"), updated_at: new Date().toISOString()
    });
    return res.status(200).json({
      environment: "sandbox", order_id: orderId, status: String(result.status || "processing"),
      qr_code: String(method.qr_code || ""), qr_code_base64: String(method.qr_code_base64 || ""),
      ticket_url: String(method.ticket_url || "")
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error("[checkout] pix_create_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível gerar o Pix de teste agora." });
  }
}

async function pixStatus(req, res) {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!token || !sandbox()) return res.status(503).json({ error: "Consulta Pix disponível somente no Preview de testes." });
  const orderId = String(req.body && req.body.order_id || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return res.status(400).json({ error: "Pedido inválido." });
  try {
    const db = getAdminDb(), orderRef = db.collection(ORDERS).doc(orderId), snap = await orderRef.get();
    if (!snap.exists) return res.status(404).json({ error: "Pedido não encontrado." });
    const local = snap.data();
    if (local.environment !== "sandbox" || local.payment_method !== "pix" || !local.mp_order_id) {
      return res.status(403).json({ error: "Este pedido não pertence a uma cobrança Pix de teste." });
    }
    const response = await fetch(MP_API + "/v1/orders/" + encodeURIComponent(local.mp_order_id), {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }
    });
    const remote = await response.json().catch(() => ({}));
    if (!response.ok || String(remote.external_reference || "") !== orderId) {
      console.error("[checkout] pix_status_lookup_failed", { status: response.status });
      return res.status(502).json({ error: "Não foi possível consultar o Pix no Mercado Pago." });
    }
    if (money(remote.total_amount) !== money(local.amount)) return res.status(409).json({ error: "O valor consultado não corresponde ao pedido." });
    const payment = remote.transactions?.payments?.[0] || {}, method = payment.payment_method || {};
    const status = String(remote.status || payment.status || "processing"), paymentStatus = String(payment.status || status);
    if (status === "processed" || paymentStatus === "processed") {
      await orderRef.update({
        status: "paid", payment_status: paymentStatus, payment_id: String(payment.id || local.payment_id || ""),
        paid_at: local.paid_at || new Date().toISOString(), updated_at: new Date().toISOString()
      });
      return res.status(200).json({ status: "approved", message: "Pix confirmado! Seu pedido de teste foi aprovado." });
    }
    if (["failed", "canceled", "refunded", "charged_back"].includes(status)) {
      await orderRef.update({ status, payment_status: paymentStatus, updated_at: new Date().toISOString() });
    }
    return res.status(200).json({
      status, payment_status: paymentStatus, qr_code: String(method.qr_code || ""),
      qr_code_base64: String(method.qr_code_base64 || ""), ticket_url: String(method.ticket_url || ""),
      message: status === "failed" ? "O pagamento Pix não foi aprovado." : status === "canceled" ? "Este Pix foi cancelado ou expirou." : "Aguardando confirmação do Pix."
    });
  } catch (error) {
    console.error("[checkout] pix_status_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível consultar o status do Pix agora." });
  }
}

module.exports = async function handler(req, res) {
  if (req.method === "GET" && req.query && req.query.diagnostic === "pix") return paymentMethods(req, res);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }

  if (req.method === "POST" && req.body && req.body.action === "pix_create") return createPix(req, res);
  if (req.method === "POST" && req.body && req.body.action === "pix_status") return pixStatus(req, res);
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!token) return res.status(503).json({ error: "Configure o Access Token de teste do Mercado Pago na Vercel para habilitar o checkout." });
  if (!sandbox()) {
    return res.status(503).json({ error: "O Checkout está disponível somente com credenciais de teste no ambiente Preview." });
  }

  const body = req.body || {};
  const items = body.items;
  const buyer = body.buyer || {};
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
    return res.status(400).json({ error: "Carrinho inválido." });
  }
  const name = String(buyer.name || "").trim().slice(0, 100);
  const email = String(buyer.email || "").trim().toLowerCase().slice(0, 150);
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Informe nome e e-mail válidos." });
  }
  const phone = String(buyer.phone || "").replace(/\D/g,"");
  const inputAddress = body.address || {};
  const limits = {street:120,number:20,complement:80,district:80,city:80,state:2};
  const address = Object.fromEntries(Object.entries(limits).map(([key,max])=>[key,String(inputAddress[key]||"").trim().slice(0,max)]));
  address.state=address.state.toUpperCase();
  const states=new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
  if(!/^\d{10,11}$/.test(phone)||!address.street||!address.number||!address.district||!address.city||!states.has(address.state)){
    return res.status(400).json({error:"Informe telefone com DDD e endereço de entrega completos."});
  }
  const normalized = [];
  const seen = new Set();
  for (const item of items) {
    const id = String(item && item.id || "").trim();
    const quantity = Number(item && item.quantity);
    if (!id || id.length > 150 || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || seen.has(id)) {
      return res.status(400).json({ error: "Há um produto ou quantidade inválida no carrinho." });
    }
    seen.add(id);
    normalized.push({ id, quantity });
  }

  try {
    const db = getAdminDb();
    const products = [];
    let total = 0;
    for (const item of normalized) {
      const snap = await db.collection(CATALOG).doc(item.id).get();
      if (!snap.exists) return res.status(409).json({ error: "Um produto do carrinho não está mais disponível." });
      const product = snap.data();
      const price = money(product.preco);
      const stock = Math.max(0, Number(product.estoque || 0));
      if (product.ativo === false || !Number.isFinite(price) || price <= 0 || stock < item.quantity) {
        return res.status(409).json({ error: "Estoque insuficiente ou produto indisponível: " + String(product.nome || "Produto").slice(0, 80) });
      }
      total += price * item.quantity;
      products.push({
        id: item.id,
        title: String(product.nome || "Produto").slice(0, 120),
        quantity: item.quantity,
        unit_price: price,
        currency_id: "BRL"
      });
    }

    const requested = body.shipping || {};
    const quoted = await quote(normalized, requested.cep);
    const rate = quoted.rates.find(r=>r.id===String(requested.id||""));
    if (!rate || rate.price!==Number(requested.price) || quoted.subtotal!==money(total) || quoted.subtotal!==Number(requested.subtotal)) {
      return res.status(409).json({error:"O valor dos produtos ou do frete mudou. Calcule novamente antes de pagar."});
    }
    const shipping = {...rate, cep:quoted.cep, address, provisional:quoted.provisional, environment:"sandbox"};
    const orderId = crypto.randomUUID();
    const now = new Date().toISOString();
    await db.collection(ORDERS).doc(orderId).create({
      status: "pending",
      environment: "sandbox",
      buyer: { name, email, phone },
      items: normalized,
      item_snapshot: products,
      shipping,
      amount: money(total + rate.price),
      created_at: now,
      updated_at: now
    });

    const deploymentHost = String(process.env.VERCEL_URL || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (!deploymentHost) throw new Error("VERCEL_URL não configurado.");
    const origin = "https://" + deploymentHost;
    const preference = {
      items: products,
      shipments: { cost: rate.price, mode: "not_specified" },
      payer: { name, email },
      payment_methods: {
        // Keep Pix (bank_transfer) and credit cards available; remove boleto and debit cards.
        excluded_payment_types: [
          { id: "ticket" },
          { id: "debit_card" }
        ]
      },
      external_reference: orderId,
      notification_url: origin + "/api/checkout/webhook",
      back_urls: {
        success: origin + "/?checkout=return&order_id=" + encodeURIComponent(orderId),
        pending: origin + "/?checkout=return&order_id=" + encodeURIComponent(orderId),
        failure: origin + "/?checkout=return&order_id=" + encodeURIComponent(orderId)
      },
      auto_return: "approved",
      statement_descriptor: "IT PINK CLUB",
      metadata: { order_id: orderId, environment: "sandbox" }
    };

    const response = await fetch(MP_API + "/checkout/preferences", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "X-Idempotency-Key": orderId
      },
      body: JSON.stringify(preference)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.init_point) {
      await db.collection(ORDERS).doc(orderId).update({ status: "preference_error", updated_at: new Date().toISOString() });
      console.error("[checkout] preference_rejected", { status: response.status });
      return res.status(502).json({ error: "O Mercado Pago não conseguiu iniciar o pagamento de teste." });
    }
    await db.collection(ORDERS).doc(orderId).update({
      preference_id: String(result.id || ""),
      updated_at: new Date().toISOString()
    });
    return res.status(200).json({ checkout_url: result.init_point, order_id: orderId, environment: "sandbox" });
  } catch (error) {
    if (error.status) return res.status(error.status).json({error:error.message});
    console.error("[checkout] create_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível iniciar o checkout. Verifique a configuração do servidor." });
  }
};
