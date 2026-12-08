const { readTokens, saveTokens } = require("./token-store");

const API = "https://sandbox.melhorenvio.com.br";
const CALLBACK_HOST = String(process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || "").split("://").pop().split("/")[0];
const CALLBACK = CALLBACK_HOST ? "https://" + CALLBACK_HOST + "/api/melhor-envio/callback" : "";

async function getAccessToken() {
  const tokens = await readTokens();
  if (!tokens || !tokens.access_token || !tokens.refresh_token) {
    throw new Error("Melhor Envio não está conectado neste ambiente.");
  }
  if (tokens.environment !== "sandbox") throw new Error("Ambiente de token incompatível.");

  if (Number(tokens.expires_at) > Date.now() + 5 * 60 * 1000) return tokens.access_token;

  const clientId = process.env.MELHOR_ENVIO_CLIENT_ID;
  const clientSecret = process.env.MELHOR_ENVIO_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Credenciais OAuth não configuradas.");

  const response = await fetch(API + "/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
      "User-Agent": "It Pink Club (itpinkclub@gmail.com)"
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: String(Number(clientId)),
      client_secret: clientSecret,
      refresh_token: tokens.refresh_token
    }).toString()
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token || !data.refresh_token) {
    console.error("[melhor-envio] token_refresh_rejected", { status: response.status });
    throw new Error("Não foi possível renovar a autorização do Melhor Envio.");
  }
  const now = Date.now();
  await saveTokens({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    token_type: data.token_type || "Bearer",
    expires_at: now + Number(data.expires_in || 2592000) * 1000,
    saved_at: now,
    environment: "sandbox"
  });
  return data.access_token;
}

module.exports = { getAccessToken };
