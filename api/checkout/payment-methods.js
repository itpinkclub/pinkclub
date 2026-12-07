const { sandbox } = require("../../lib/shared/shipping");

const MP_API = "https://api.mercadopago.com";

module.exports = async function handler(req, res) {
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

    const pix = methods.find(method =>
      String(method.id || "").toLowerCase() === "pix" ||
      (String(method.payment_type_id || "").toLowerCase() === "bank_transfer" &&
       String(method.id || "").toLowerCase().includes("pix"))
    );
    return res.status(200).json({
      environment: "sandbox",
      pix: pix ? {
        id: String(pix.id || ""),
        payment_type_id: String(pix.payment_type_id || ""),
        status: String(pix.status || "unknown"),
        available: String(pix.status || "").toLowerCase() === "active"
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
};
