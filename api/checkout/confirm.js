const { getAdminDb } = require("../../lib/shared/firebase-admin");
const API = "https://api-sandbox.asaas.com/v3";
const ORDERS = "itpinkclub_pedidos_sandbox";
const money = value => Math.round(Number(value) * 100) / 100;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }
  const orderId = String(req.body && req.body.order_id || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return res.status(400).json({ error: "Pedido inválido." });
  try {
    const db = getAdminDb(), ref = db.collection(ORDERS).doc(orderId), snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Pedido não encontrado." });
    const order = snap.data();
    if (order.provider !== "asaas" || order.environment !== "sandbox" || !order.asaas_payment_id) return res.status(403).json({ error: "Este pedido não pertence ao Asaas Sandbox." });
    const token = process.env.ASAAS_API_KEY || "";
    if (!token) return res.status(503).json({ error: "Configure ASAAS_API_KEY no Preview da Vercel." });
    const response = await fetch(API + "/payments/" + encodeURIComponent(order.asaas_payment_id), { headers: { access_token: token, Accept: "application/json" } });
    const payment = await response.json().catch(() => ({}));
    if (!response.ok || String(payment.externalReference || "") !== orderId || money(payment.value) !== money(order.amount)) return res.status(409).json({ error: "A cobrança consultada não corresponde a este pedido." });
    const status = String(payment.status || "PENDING");
    if (["CONFIRMED", "RECEIVED"].includes(status)) await ref.update({ status: "paid", payment_status: status, paid_at: order.paid_at || new Date().toISOString(), updated_at: new Date().toISOString() });
    return res.status(200).json({ status: ["CONFIRMED", "RECEIVED"].includes(status) ? "approved" : status.toLowerCase(), message: ["CONFIRMED", "RECEIVED"].includes(status) ? "Pagamento confirmado pelo Asaas." : "Pagamento ainda não confirmado." });
  } catch (error) {
    console.error("[asaas] return_confirmation_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível confirmar o pagamento agora." });
  }
};
