const crypto = require("node:crypto");

const CALLBACK_HOST = String(process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || "").replace(/^https?:\\/\\//, "").replace(/\\/$/, "");
const CALLBACK = CALLBACK_HOST ? "https://" + CALLBACK_HOST + "/api/melhor-envio/callback" : "";
const BASE = "https://sandbox.melhorenvio.com.br";

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("Método não permitido.");
  }

  if (process.env.VERCEL_ENV === "production") return res.status(503).send("A integração de frete ainda não foi habilitada em produção.");
  const user = process.env.MELHOR_ENVIO_SETUP_USER || "";
  const password = process.env.MELHOR_ENVIO_SETUP_PASSWORD || "";
  const auth = req.headers.authorization || "";
  const [scheme, encoded] = auth.split(" ");
  let suppliedUser = "", suppliedPassword = "";
  if (scheme === "Basic" && encoded) {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const split = decoded.indexOf(":");
    if (split >= 0) {
      suppliedUser = decoded.slice(0, split);
      suppliedPassword = decoded.slice(split + 1);
    }
  }
  if (!user || !password || !safeEqual(suppliedUser, user) || !safeEqual(suppliedPassword, password)) {
    res.setHeader("WWW-Authenticate", 'Basic realm="It Pink Club - configuração de frete", charset="UTF-8"');
    return res.status(401).send("Acesso restrito à administração da loja.");
  }

  const clientId = process.env.MELHOR_ENVIO_CLIENT_ID;
  const stateSecret = process.env.MELHOR_ENVIO_OAUTH_STATE_SECRET;
  if (!CALLBACK) return res.status(503).send("URL de retorno OAuth não configurada.");
  if (!clientId || !stateSecret) return res.status(503).send("Configuração OAuth incompleta.");

  const nonce = crypto.randomBytes(32).toString("hex");
  const signature = crypto.createHmac("sha256", stateSecret).update(nonce).digest("hex");
  const state = nonce + "." + signature;
  res.setHeader("Set-Cookie", "me_oauth_state=" + state + "; HttpOnly; Secure; SameSite=Lax; Path=/api/melhor-envio/callback; Max-Age=600");

  const url = new URL(BASE + "/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", CALLBACK);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "shipping-calculate ecommerce-shipping");
  return res.redirect(302, url.toString());
};
