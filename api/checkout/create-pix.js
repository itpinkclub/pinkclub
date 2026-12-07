const crypto = require("node:crypto");
const { quote, sandbox } = require("../../lib/shared/shipping");
const { getAdminDb } = require("../../lib/shared/firebase-admin");

const MP_API = "https://api.mercadopago.com";
const CATALOG = "itpinkclub_catalogo";
const ORDERS = "itpinkclub_pedidos_sandbox";
const money = value => Math.round(Number(value) * 100) / 100;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }

  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!token || !sandbox()) {
    return res.status(503).json({
      environment: "sandbox",
      error: "Pix disponível somente no Preview de testes da branch autorizada."
    });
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
  const phone = String(buyer.phone || "").replace(/\D/g, "");
  const inputAddress = body.address || {};
  const limits = { street: 120, number: 20, complement: 80, district: 80, city: 80, state: 2 };
  const address = Object.fromEntries(Object.entries(limits).map(([key, max]) =>
    [key, String(inputAddress[key] || "").trim().slice(0, max)]
  ));
  address.state = address.state.toUpperCase();
  const states = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SE TO".split(" "));
  if (!/^\d{10,11}$/.test(phone) || !address.street || !address.number ||
      !address.district || !address.city || !states.has(address.state)) {
    return res.status(400).json({ error: "Informe telefone com DDD e endereço de entrega completos." });
  }

  const normalized = [];
  const seen = new Set();
  for (const item of items) {
    const id = String(item && item.id || "").trim();
    const quantity = Number(item && item.quantity);
    if (!id || id.length > 150 || id.includes("/") || !Number.isInteger(quantity) ||
        quantity < 1 || quantity > 20 || seen.has(id)) {
      return res.status(400).json({ error: "Há um produto ou quantidade inválida no carrinho." });
    }
    seen.add(id);
    normalized.push({ id, quantity });
  }

  try {
    const db = getAdminDb();
    const products = [];
    let subtotal = 0;
    for (const item of normalized) {
      const snap = await db.collection(CATALOG).doc(item.id).get();
      if (!snap.exists) return res.status(409).json({ error: "Um produto do carrinho não está mais disponível." });
      const product = snap.data();
      const price = money(product.preco);
      const stock = Math.max(0, Number(product.estoque || 0));
      if (product.ativo === false || !Number.isFinite(price) || price <= 0 || stock < item.quantity) {
        return res.status(409).json({ error: "Estoque insuficiente ou produto indisponível: " + String(product.nome || "Produto").slice(0, 80) });
      }
      subtotal += price * item.quantity;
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
    const rate = quoted.rates.find(r => r.id === String(requested.id || ""));
    if (!rate || rate.price !== Number(requested.price) ||
        quoted.subtotal !== money(subtotal) || quoted.subtotal !== Number(requested.subtotal)) {
      return res.status(409).json({ error: "O valor dos produtos ou do frete mudou. Calcule novamente antes de pagar." });
    }

    const amount = money(subtotal + rate.price);
    const orderId = crypto.randomUUID();
    const now = new Date().toISOString();
    const shipping = { ...rate, cep: quoted.cep, address, provisional: quoted.provisional, environment: "sandbox" };
    const orderRef = db.collection(ORDERS).doc(orderId);
    await orderRef.create({
      status: "pending",
      environment: "sandbox",
      payment_method: "pix",
      buyer: { name, email, phone },
      items: normalized,
      item_snapshot: products,
      shipping,
      amount,
      created_at: now,
      updated_at: now
    });

    const mpResponse = await fetch(MP_API + "/v1/orders", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Idempotency-Key": orderId
      },
      body: JSON.stringify({
        type: "online",
        total_amount: amount.toFixed(2),
        external_reference: orderId,
        processing_mode: "automatic",
        description: "Pedido It Pink Club",
        config: { location: { state_id: "BR-" + address.state } },
        transactions: {
          payments: [{
            amount: amount.toFixed(2),
            payment_method: { id: "pix", type: "bank_transfer" },
            expiration_time: "PT30M"
          }]
        },
        payer: { email }
      })
    });
    const result = await mpResponse.json().catch(() => ({}));
    if (!mpResponse.ok || !result.id) {
      await orderRef.update({ status: "pix_creation_error", updated_at: new Date().toISOString() });
      console.error("[checkout] pix_order_rejected", { status: mpResponse.status });
      return res.status(502).json({ error: "O Mercado Pago não conseguiu gerar o Pix de teste. Tente novamente." });
    }

    const payment = result.transactions?.payments?.[0] || {};
    const method = payment.payment_method || {};
    await orderRef.update({
      mp_order_id: String(result.id),
      payment_id: String(payment.id || ""),
      payment_status: String(payment.status || result.status || "created"),
      updated_at: new Date().toISOString()
    });

    return res.status(200).json({
      environment: "sandbox",
      order_id: orderId,
      status: String(result.status || "processing"),
      qr_code: String(method.qr_code || ""),
      qr_code_base64: String(method.qr_code_base64 || ""),
      ticket_url: String(method.ticket_url || "")
    });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error("[checkout] pix_create_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível gerar o Pix de teste agora." });
  }
};
