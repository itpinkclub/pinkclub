const crypto = require("node:crypto");
const { getAccessToken } = require("./client");

const API = "https://sandbox.melhorenvio.com.br";

function authorized(req) {
  const user = process.env.MELHOR_ENVIO_SETUP_USER || "";
  const password = process.env.MELHOR_ENVIO_SETUP_PASSWORD || "";
  const [scheme, encoded] = String(req.headers.authorization || "").split(" ");
  if (!user || !password || scheme !== "Basic" || !encoded) return false;
  let supplied = "";
  try { supplied = Buffer.from(encoded, "base64").toString("utf8"); } catch (_) { return false; }
  const expected = user + ":" + password;
  return supplied.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método não permitido." });
  }
  if (!authorized(req)) {
    res.setHeader("WWW-Authenticate", 'Basic realm="It Pink Club - teste de conexão", charset="UTF-8"');
    return res.status(401).json({ error: "Acesso restrito à administração da loja." });
  }

  try {
    const accessToken = await getAccessToken();
    const response = await fetch(API + "/api/v2/me/shipment/services", {
      method: "GET",
      headers: {
        "Authorization": "Bearer " + accessToken,
        "Accept": "application/json",
        "User-Agent": "It Pink Club (itpinkclub@gmail.com)"
      }
    });

    if (response.status === 401) {
      return res.status(502).json({ connected: false, stage: "api_auth", message: "O Melhor Envio não aceitou o token." });
    }
    if (response.status === 403) {
      return res.status(502).json({ connected: false, stage: "scope", message: "O token foi recebido, mas a API recusou a permissão desta consulta." });
    }
    if (!response.ok) {
      console.error("[melhor-envio] connection_test_rejected", { status: response.status });
      return res.status(502).json({ connected: false, stage: "api", message: "A API respondeu com erro durante o teste." });
    }

    const data = await response.json().catch(() => null);
    const orders = Array.isArray(data) ? data : (Array.isArray(data && data.data) ? data.data : null);
    return res.status(200).json({
      connected: true,
      environment: "sandbox",
      api_status: response.status,
      services_count: orders ? orders.length : null,
      message: "Token aceito pelo Melhor Envio; consulta de serviços autorizada."
    });
  } catch (error) {
    console.error("[melhor-envio] connection_test_failed", {
      type: error && error.name ? String(error.name).slice(0, 50) : "Error"
    });
    return res.status(502).json({
      connected: false,
      stage: "token_or_storage",
      message: "Não foi possível validar o token ou acessar o armazenamento seguro."
    });
  }
};
