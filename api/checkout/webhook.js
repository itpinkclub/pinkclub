const MP_API = "https://api.mercadopago.com";

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }

  // Produção permanece bloqueada até a configuração e homologação das credenciais.
  if (process.env.VERCEL_ENV === "production") {
    return res.status(503).json({ received: false, error: "Webhook ainda não habilitado em produção." });
  }

  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN || "";
  if (!/^TEST-/.test(token)) {
    return res.status(503).json({ received: false, error: "Webhook disponível somente no Sandbox." });
  }

  const paymentId = String(
    (req.query && (req.query["data.id"] || req.query.id)) ||
    (req.body && req.body.data && req.body.data.id) ||
    (req.body && req.body.id) || ""
  ).trim();

  // IDs de pagamento são numéricos; rejeita entradas inválidas antes da consulta.
  if (!/^\d{1,30}$/.test(paymentId)) {
    return res.status(200).json({ received: true, ignored: true });
  }

  try {
    // Nunca confiamos no status/valor enviados no webhook: consultamos a API oficial.
    const response = await fetch(MP_API + "/v1/payments/" + encodeURIComponent(paymentId), {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }
    });
    const payment = await response.json().catch(() => ({}));
    if (!response.ok || !payment.external_reference) {
      return res.status(200).json({ received: true, verified: false });
    }

    // A rotina de confirmação valida referência, valor, status e estoque novamente.
    const confirm = require("./confirm");
    const confirmationResponse = {
      code: 200,
      payload: null,
      setHeader() {},
      status(code) { this.code = code; return this; },
      json(payload) { this.payload = payload; return this; },
      end() { return this; }
    };
    await confirm({
      method: "POST",
      body: { order_id: String(payment.external_reference), payment_id: paymentId }
    }, confirmationResponse);

    if (confirmationResponse.code >= 500) {
      return res.status(500).json({ received: false, retry: true });
    }
    return res.status(200).json({ received: true, confirmed: confirmationResponse.payload?.status === "approved" });
  } catch (error) {
    console.error("[checkout] webhook_processing_failed", { type: error && error.name ? String(error.name).slice(0, 60) : "Error" });
    return res.status(500).json({ received: false, retry: true });
  }
};
