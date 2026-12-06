module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("Método não permitido.");
  }

  const { error } = req.query || {};

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");

  if (error) {
    return res.status(200).send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Autorização não concluída | It Pink Club</title><body style="font:16px Arial,sans-serif;max-width:620px;margin:12vh auto;padding:24px;color:#392a32"><h1>Autorização não concluída</h1><p>O acesso ao Melhor Envio não foi autorizado. Você pode fechar esta página.</p><p>It Pink Club</p></body></html>`);
  }

  if (req.query && req.query.code) {
    return res.status(503).send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Integração em configuração | It Pink Club</title><body style="font:16px Arial,sans-serif;max-width:620px;margin:12vh auto;padding:24px;color:#392a32"><h1>Integração em configuração</h1><p>O retorno de autorização foi recebido, mas a troca segura do código por tokens ainda não está habilitada. Não tente autorizar a conta novamente até a configuração ser concluída.</p><p>It Pink Club</p></body></html>`);
  }

  return res.status(200).send(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Retorno Melhor Envio | It Pink Club</title><body style="font:16px Arial,sans-serif;max-width:620px;margin:12vh auto;padding:24px;color:#392a32"><h1>Endereço de retorno configurado</h1><p>Este endereço pertence à integração da It Pink Club com o Melhor Envio.</p></body></html>`);
};