const { getAdminDb } = require("../../lib/shared/firebase-admin");
const { sandbox } = require("../../lib/shared/shipping");

const MP_API = "https://api.mercadopago.com";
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
    return res.status(503).json({ error: "Consulta Pix disponível somente no Preview de testes." });
  }
  const orderId = String(req.body && req.body.order_id || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
    return res.status(400).json({ error: "Pedido inválido." });
  }

  try {
    const db = getAdminDb();
    const orderRef = db.collection(ORDERS).doc(orderId);
    const snap = await orderRef.get();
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
    if (money(remote.total_amount) !== money(local.amount)) {
      return res.status(409).json({ error: "O valor consultado não corresponde ao pedido." });
    }

    const payment = remote.transactions?.payments?.[0] || {};
    const method = payment.payment_method || {};
    const status = String(remote.status || payment.status || "processing");
    const paymentStatus = String(payment.status || status);
    if (status === "processed" || paymentStatus === "processed") {
      await orderRef.update({
        status: "paid",
        payment_status: paymentStatus,
        payment_id: String(payment.id || local.payment_id || ""),
        paid_at: local.paid_at || new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      return res.status(200).json({ status: "approved", message: "Pix confirmado! Seu pedido de teste foi aprovado." });
    }

    if (["failed", "canceled", "refunded", "charged_back"].includes(status)) {
      await orderRef.update({ status, payment_status: paymentStatus, updated_at: new Date().toISOString() });
    }
    return res.status(200).json({
      status,
      payment_status: paymentStatus,
      qr_code: String(method.qr_code || ""),
      qr_code_base64: String(method.qr_code_base64 || ""),
      ticket_url: String(method.ticket_url || ""),
      message: status === "failed" ? "O pagamento Pix não foi aprovado." :
        status === "canceled" ? "Este Pix foi cancelado ou expirou." : "Aguardando confirmação do Pix."
    });
  } catch (error) {
    console.error("[checkout] pix_status_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ error: "Não foi possível consultar o status do Pix agora." });
  }
};
