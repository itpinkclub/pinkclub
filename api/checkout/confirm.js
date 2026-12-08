const { getAdminDb } = require("../_lib/firebase-admin");

const MP_API = "https://api.mercadopago.com";
const ORDERS = "itpinkclub_pedidos";
const CATALOG = "itpinkclub_catalogo";
const money = value => Math.round(Number(value) * 100) / 100;

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }
  if (process.env.VERCEL_ENV === "production") return res.status(503).json({ error: "A confirmação de pagamentos ainda não foi habilitada em produção." });
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!/^TEST-/.test(token)) return res.status(503).json({ error: "Confirmação disponível somente no Sandbox." });

  const orderId = String(req.body && req.body.order_id || "").trim();
  const paymentId = String(req.body && req.body.payment_id || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^\d{1,30}$/.test(paymentId)) {
    return res.status(400).json({ error: "Dados de confirmação inválidos." });
  }

  try {
    const db = getAdminDb();
    const orderRef = db.collection(ORDERS).doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) return res.status(404).json({ error: "Pedido não encontrado." });
    const order = orderSnap.data();
    if (order.environment !== "sandbox") return res.status(403).json({ error: "Ambiente do pedido inválido." });
    if (order.status === "paid") return res.status(200).json({ status: "approved", message: "Pagamento já confirmado." });

    const paymentResponse = await fetch(MP_API + "/v1/payments/" + encodeURIComponent(paymentId), {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }
    });
    const payment = await paymentResponse.json().catch(() => ({}));
    if (!paymentResponse.ok || String(payment.external_reference || "") !== orderId) {
      return res.status(409).json({ error: "O pagamento não corresponde a este pedido." });
    }
    if (payment.status !== "approved") {
      return res.status(200).json({ status: String(payment.status || "unknown"), message: "Pagamento ainda não aprovado." });
    }
    if (money(payment.transaction_amount) !== money(order.amount)) {
      return res.status(409).json({ error: "O valor confirmado não corresponde ao pedido." });
    }

    await db.runTransaction(async transaction => {
      const freshOrderSnap = await transaction.get(orderRef);
      if (!freshOrderSnap.exists) throw new Error("ORDER_MISSING");
      const freshOrder = freshOrderSnap.data();
      if (freshOrder.status === "paid") return;
      if (freshOrder.status !== "pending") throw new Error("ORDER_NOT_PENDING");

      const productRefs = freshOrder.items.map(item => db.collection(CATALOG).doc(item.id));
      const productSnaps = [];
      for (const ref of productRefs) productSnaps.push(await transaction.get(ref));
      for (let i = 0; i < productSnaps.length; i++) {
        const snap = productSnaps[i];
        const item = freshOrder.items[i];
        if (!snap.exists || snap.data().ativo === false || Number(snap.data().estoque || 0) < item.quantity) {
          throw new Error("STOCK_UNAVAILABLE");
        }
      }
      for (let i = 0; i < productSnaps.length; i++) {
        const item = freshOrder.items[i];
        const data = productSnaps[i].data();
        const remaining = Math.max(0, Number(data.estoque || 0) - item.quantity);
        transaction.update(productRefs[i], { estoque: remaining, updatedAt: new Date().toISOString() });
        transaction.update(db.collection("itpinkclub_produtos").doc(item.id), { estoque: remaining, updatedAt: new Date().toISOString() });
      }
      transaction.update(orderRef, {
        status: "paid",
        payment_id: paymentId,
        payment_status: payment.status,
        paid_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    });
    return res.status(200).json({ status: "approved", message: "Pagamento confirmado." });
  } catch (error) {
    const stockIssue = error && error.message === "STOCK_UNAVAILABLE";
    console.error("[checkout] confirmation_failed", { reason: stockIssue ? "stock_unavailable" : "processing_error" });
    return res.status(stockIssue ? 409 : 500).json({
      error: stockIssue
        ? "O pagamento foi aprovado, mas o estoque precisa de conferência manual antes de separar o pedido."
        : "Não foi possível confirmar o pagamento agora."
    });
  }
};
