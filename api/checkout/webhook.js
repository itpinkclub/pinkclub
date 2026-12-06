module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }
  // A confirmação efetiva é feita consultando a API autenticada do Mercado Pago
  // no retorno do comprador. O webhook apenas confirma recebimento; nunca confia
  // no status ou no valor enviados diretamente na notificação.
  return res.status(200).json({ received: true });
};
