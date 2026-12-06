const { getAccessToken } = require("./client");

const API = "https://sandbox.melhorenvio.com.br";
const ORIGIN_POSTAL_CODE = "06768100";

function authorized(req) {
  if (process.env.VERCEL_ENV === "production") return res.status(503).json({ error: "A cotação de frete ainda não foi habilitada em produção." });
  const user = process.env.MELHOR_ENVIO_SETUP_USER || "";
  const password = process.env.MELHOR_ENVIO_SETUP_PASSWORD || "";
  const [scheme, encoded] = String(req.headers.authorization || "").split(" ");
  if (!user || !password || scheme !== "Basic" || !encoded) return false;
  let supplied = "";
  try { supplied = Buffer.from(encoded, "base64").toString("utf8"); } catch (_) { return false; }
  const expected = user + ":" + password;
  return supplied.length === expected.length &&
    require("node:crypto").timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

function validProduct(p) {
  return p && typeof p === "object" &&
    typeof p.id === "string" && p.id.trim().length > 0 && p.id.length <= 80 &&
    ["width", "height", "length", "weight"].every(k => Number.isFinite(p[k]) && p[k] > 0) &&
    Number.isFinite(p.insurance_value) && p.insurance_value >= 0 &&
    Number.isInteger(p.quantity) && p.quantity > 0 && p.quantity <= 100;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }
  if (!authorized(req)) {
    res.setHeader("WWW-Authenticate", 'Basic realm="It Pink Club - cotação de frete", charset="UTF-8"');
    return res.status(401).json({ error: "Acesso restrito à administração da loja." });
  }

  const body = req.body || {};
  const to = String(body.to_postal_code || "").replace(/\D/g, "");
  const products = body.products;
  if (!/^\d{8}$/.test(to)) return res.status(400).json({ error: "Informe um CEP de destino válido com 8 dígitos." });
  if (!Array.isArray(products) || products.length < 1 || products.length > 30 || !products.every(validProduct)) {
    return res.status(400).json({
      error: "Informe de 1 a 30 produtos com dimensões em centímetros, peso em kg, valor em reais e quantidade válidos.",
      required_fields: ["id", "width", "height", "length", "weight", "insurance_value", "quantity"]
    });
  }

  try {
    const accessToken = await getAccessToken();
    const response = await fetch(API + "/api/v2/me/shipment/calculate", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + accessToken,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": "It Pink Club (itpinkclub@gmail.com)"
      },
      body: JSON.stringify({
        from: { postal_code: ORIGIN_POSTAL_CODE },
        to: { postal_code: to },
        products: products.map(p => ({
          id: p.id.trim(),
          width: Number(p.width),
          height: Number(p.height),
          length: Number(p.length),
          weight: Number(p.weight),
          insurance_value: Number(p.insurance_value),
          quantity: Number(p.quantity)
        })),
        options: { receipt: false, own_hand: false }
      })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      console.error("[melhor-envio] quote_rejected", { status: response.status });
      return res.status(response.status >= 500 ? 502 : 422).json({
        error: "O Melhor Envio não conseguiu calcular este frete. Revise os dados e tente novamente."
      });
    }
    const rates = Array.isArray(data) ? data : (Array.isArray(data && data.data) ? data.data : []);
    return res.status(200).json({
      environment: "sandbox",
      from_postal_code: ORIGIN_POSTAL_CODE,
      to_postal_code: to,
      rates: rates.map(rate => ({
        id: rate.id,
        name: rate.name,
        company: rate.company && { name: rate.company.name, picture: rate.company.picture },
        price: rate.custom_price ?? rate.price ?? null,
        delivery_time: rate.custom_delivery_time ?? rate.delivery_time ?? null,
        delivery_range: rate.custom_delivery_range ?? rate.delivery_range ?? null,
        error: rate.error || null
      }))
    });
  } catch (error) {
    console.error("[melhor-envio] quote_failed", { type: error && error.name ? String(error.name).slice(0, 50) : "Error" });
    return res.status(502).json({ error: "Não foi possível acessar o Melhor Envio no momento." });
  }
};
