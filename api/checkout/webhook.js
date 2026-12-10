const crypto = require("node:crypto");
const { getAdminDb } = require("../../lib/shared/firebase-admin");
const ORDERS = "itpinkclub_pedidos_sandbox";
const money = value => Math.round(Number(value) * 100) / 100;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }
  const expected = process.env.ASAAS_WEBHOOK_TOKEN || "";
  const received = String(req.headers["asaas-access-token"] || "");
  if (!expected || !received || received.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return res.status(401).json({ error: "Webhook não autorizado." });
  try {
    const payment = (req.body || {}).payment || {};
    const orderId = String(payment.externalReference || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId) || !payment.id) return res.status(200).json({ received: true, ignored: true });
    const db = getAdminDb(), ref = db.collection(ORDERS).doc(orderId), snap = await ref.get();
    if (!snap.exists) return res.status(200).json({ received: true, ignored: true });
    const order = snap.data();
    if (order.provider !== "asaas" || order.environment !== "sandbox" || money(payment.value) !== money(order.amount)) return res.status(403).json({ error: "Cobrança não corresponde ao pedido." });
    const status = String(payment.status || "");
    const update = { asaas_payment_id: String(payment.id), payment_status: status, updated_at: new Date().toISOString() };
    if (["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(String(req.body.event || "")) || ["CONFIRMED", "RECEIVED"].includes(status)) {
      update.status = "paid"; update.paid_at = new Date().toISOString();
    } else if (["PAYMENT_OVERDUE", "PAYMENT_DELETED", "PAYMENT_REFUNDED"].includes(String(req.body.event || ""))) update.status = status.toLowerCase();
    await ref.update(update);
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error("[asaas] webhook_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível processar a notificação agora." });
  }
};
