const crypto = require("node:crypto");
const { getAdminDb } = require("../../lib/shared/firebase-admin");

const MP_API = "https://api.mercadopago.com";
const ORDERS = "itpinkclub_pedidos_sandbox";
const money = value => Math.round(Number(value) * 100) / 100;

function header(req, name) {
  const value = req.headers && (req.headers[name] || req.headers[name.toLowerCase()]);
  return Array.isArray(value) ? value[0] : String(value || "");
}

function verifySignature(req, paymentId) {
  const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET || "";
  if (!secret) return false;
  const signature = header(req, "x-signature");
  const requestId = header(req, "x-request-id");
  const parts = Object.fromEntries(signature.split(",").map(part => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  }));
  if (!parts.ts || !parts.v1 || !requestId || !/^\d+$/.test(paymentId)) return false;
  const manifest = "id:" + paymentId.toLowerCase() + ";request-id:" + requestId + ";ts:" + parts.ts + ";";
  const expected = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  const received = Buffer.from(parts.v1, "hex");
  const calculated = Buffer.from(expected, "hex");
  return received.length === calculated.length && crypto.timingSafeEqual(received, calculated);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }

  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!token) return res.status(503).json({ error: "Access Token de teste do Mercado Pago não configurado." });
  if (!/^APP_USR-/.test(token)) return res.status(503).json({ error: "Webhook habilitado somente com credenciais de teste APP_USR." });

  const paymentId = String(
    req.query && (req.query["data.id"] || req.query.id) ||
    req.body && req.body.data && req.body.data.id ||
    ""
  ).trim();
  if (!/^\d{1,30}$/.test(paymentId)) return res.status(400).json({ error: "Notificação sem identificador de pagamento válido." });
  if (!verifySignature(req, paymentId)) return res.status(401).json({ error: "Assinatura da notificação inválida." });

  try {
    const paymentResponse = await fetch(MP_API + "/v1/payments/" + encodeURIComponent(paymentId), {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }
    });
    const payment = await paymentResponse.json().catch(() => ({}));
    if (!paymentResponse.ok) return res.status(502).json({ error: "Não foi possível consultar o pagamento no Mercado Pago." });

    const orderId = String(payment.external_reference || "");
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return res.status(200).json({ received: true, ignored: true });
    if (payment.live_mode !== false) return res.status(403).json({ error: "Pagamento fora do ambiente de testes." });

    const db = getAdminDb();
    const orderRef = db.collection(ORDERS).doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) return res.status(404).json({ error: "Pedido não encontrado." });
    const order = orderSnap.data();
    if (order.environment !== "sandbox") return res.status(403).json({ error: "Ambiente do pedido inválido." });
    if (money(payment.transaction_amount) !== money(order.amount) || payment.currency_id !== "BRL") {
      return res.status(409).json({ error: "Valor ou moeda do pagamento não corresponde ao pedido." });
    }

    await db.runTransaction(async transaction => {
      const freshSnap = await transaction.get(orderRef);
      if (!freshSnap.exists) throw new Error("ORDER_MISSING");
      const fresh = freshSnap.data();
      if (fresh.status === "paid" && payment.status === "approved") return;
      const update = {
        payment_id: paymentId,
        payment_status: String(payment.status || "unknown"),
        payment_type: String(payment.payment_type_id || ""),
        updated_at: new Date().toISOString()
      };
      if (payment.status === "approved") {
        update.status = "paid";
        update.paid_at = new Date().toISOString();
      } else if (["rejected", "cancelled", "refunded", "charged_back"].includes(payment.status)) {
        update.status = payment.status;
      }
      transaction.update(orderRef, update);
    });

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error("[checkout] webhook_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível processar a notificação agora." });
  }
};
