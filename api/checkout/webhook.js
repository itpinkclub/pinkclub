const crypto = require("node:crypto");
const MP_API = "https://api.mercadopago.com";

function verifySignature(req, paymentId, secret) {
  const signature = String(req.headers["x-signature"] || "");
  const requestId = String(req.headers["x-request-id"] || "");
  const parts = Object.fromEntries(signature.split(",").map(part => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  }));
  const ts = parts.ts || "";
  const received = parts.v1 || "";
  if (!/^\\d+$/.test(ts) || !/^[a-f0-9]{64}$/i.test(received) || !requestId || !paymentId) return false;
  const manifest = "id:" + paymentId.toLowerCase() + ";request-id:" + requestId + ";ts:" + ts + ";";
  const expected = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(received, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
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
  const webhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET || "";
  if (!webhookSecret) {
    return res.status(503).json({ received: false, error: "Segredo de assinatura do webhook não configurado." });
  }

  const paymentId = String(
    (req.query && (req.query["data.id"] || req.query.id)) ||
    (req.body && req.body.data && req.body.data.id) ||
    (req.body && req.body.id) || ""
  ).trim();

  if (!/^\\d{1,30}$/.test(paymentId)) {
    return res.status(400).json({ received: false, error: "Identificador de pagamento inválido." });
  }
  if (!verifySignature(req, paymentId, webhookSecret)) {
    return res.status(401).json({ received: false, error: "Assinatura do webhook inválida." });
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
