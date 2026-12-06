const crypto = require("node:crypto");
const { saveTokens } = require("./token-store");

const CALLBACK_HOST = String(process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || "").replace(/^https?:\\/\\//, "").replace(/\\/$/, "");
const CALLBACK = CALLBACK_HOST ? "https://" + CALLBACK_HOST + "/api/melhor-envio/callback" : "";
const API = "https://sandbox.melhorenvio.com.br";

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function page(res, status, title, message) {
  res.status(status).setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader("Set-Cookie", "me_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/melhor-envio/callback; Max-Age=0");
  return res.send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | It Pink Club</title><body style="font:16px Arial,sans-serif;max-width:620px;margin:12vh auto;padding:24px;color:#392a32"><h1>${title}</h1><p>${message}</p><p>It Pink Club</p></body></html>`);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("Método não permitido.");
  }
  const { code, state, error } = req.query || {};
  if (error) return page(res, 400, "Autorização não concluída", "O acesso ao Melhor Envio não foi autorizado. Você pode fechar esta página.");
  const cookie = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("me_oauth_state="));
  const cookieState = cookie ? decodeURIComponent(cookie.slice("me_oauth_state=".length)) : "";
  const secret = process.env.MELHOR_ENVIO_OAUTH_STATE_SECRET || "";
  const parts = String(state || "").split(".");
  const baseChecks = {
    codePresent: Boolean(code),
    statePresent: Boolean(state),
    statePartsValid: parts.length === 2,
    cookiePresent: Boolean(cookieState),
    cookieMatchesState: Boolean(cookieState && state && safeEqual(cookieState, state)),
    stateSecretPresent: Boolean(secret)
  };
  if (!baseChecks.codePresent || !baseChecks.statePresent || !baseChecks.statePartsValid ||
      !baseChecks.cookiePresent || !baseChecks.cookieMatchesState || !baseChecks.stateSecretPresent) {
    console.error("[melhor-envio] oauth_state_validation_failed", baseChecks);
    const diagnostic = !baseChecks.codePresent ? "Código de autorização ausente."
      : !baseChecks.statePresent ? "Parâmetro de segurança ausente."
      : !baseChecks.statePartsValid ? "Formato do parâmetro de segurança inválido."
      : !baseChecks.cookiePresent ? "O navegador não enviou o cookie de segurança."
      : !baseChecks.cookieMatchesState ? "O cookie recebido não corresponde à autorização atual."
      : "A chave de validação não está configurada neste ambiente.";
    return page(res, 400, "Não foi possível validar a autorização", "A validação de segurança falhou. Diagnóstico: " + diagnostic + " Nenhum código ou segredo foi exibido.");
  }
  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest("hex");
  if (!safeEqual(expected, parts[1])) {
    console.error("[melhor-envio] oauth_state_signature_invalid", {
      stateSignaturePresent: Boolean(parts[1]),
      stateSignatureLength: parts[1].length
    });
    return page(res, 400, "Não foi possível validar a autorização", "A assinatura de segurança não confere com a chave configurada. Nenhum código ou segredo foi exibido.");
  }

  if (!CALLBACK) return page(res, 503, "Integração em configuração", "URL de retorno OAuth não configurada neste ambiente.");
  const clientId = process.env.MELHOR_ENVIO_CLIENT_ID;
  const clientSecret = process.env.MELHOR_ENVIO_CLIENT_SECRET;
  if (!clientId || !clientSecret) return page(res, 503, "Integração em configuração", "As credenciais do aplicativo ainda não estão disponíveis no ambiente de testes.");

  try {
    const tokenBody = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: String(Number(clientId)),
      client_secret: clientSecret,
      redirect_uri: CALLBACK,
      code: String(code)
    });
    const tokenResponse = await fetch(API + "/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
        "User-Agent": "It Pink Club (itpinkclub@gmail.com)"
      },
      body: tokenBody.toString()
    });
    const data = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !data.access_token || !data.refresh_token) {
      const providerError = typeof data.error === "string"
        ? data.error.replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 80)
        : "invalid_token_response";
      const providerDescription = typeof data.error_description === "string"
        ? data.error_description.replace(/[^a-zA-Z0-9 _.-]/g, "").slice(0, 120)
        : "";
      console.error("[melhor-envio] token_exchange_rejected", {
        status: tokenResponse.status,
        providerError,
        providerDescription
      });
      return page(res, 502, "Não foi possível concluir a conexão", "O Melhor Envio não confirmou a autorização. Confira o aplicativo Sandbox e tente novamente mais tarde.");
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
    return page(res, 200, "Melhor Envio conectado", "A autorização de testes foi concluída e os tokens foram guardados de forma criptografada. Você já pode fechar esta página.");
  } catch (err) {
    console.error("[melhor-envio] callback_processing_failed", {
      errorType: err && err.name ? String(err.name).slice(0, 60) : "Error"
    });
    return page(res, 500, "Falha ao salvar a autorização", "Não foi possível guardar os dados de acesso com segurança. Nenhum token foi exibido. Entre em contato com o suporte técnico.");
  }
};
