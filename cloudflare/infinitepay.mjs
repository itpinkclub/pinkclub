// InfinitePay hosted checkout. Live transport is intentionally NOT connected to the Worker.
const API = "https://api.checkout.infinitepay.io";
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const cents = value => Math.round(Number(value) * 100);
const safeId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
export function makeLinkPayload({ orderId, subtotal, shipping, origin, expiresAt }) {
  if (!safeId(orderId) || !Number.isSafeInteger(subtotal) || subtotal < 1 ||
      !Number.isSafeInteger(shipping) || shipping < 0 || subtotal + shipping < 100 ||
      !Number.isSafeInteger(subtotal + shipping)) fail("Valor do pedido inválido.");
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin) fail("Origem de checkout inválida.");
  const items = [{ description: "It Pink Club - produtos do pedido", quantity: 1, price: subtotal }];
  if (shipping) items.push({ description: "Frete", quantity: 1, price: shipping });
  return { items, order_nsu: orderId,
    redirect_url: origin + "/?checkout=infinitepay-return",
    webhook_url: origin + "/api/checkout/infinitepay/webhook",
    options: { single_payment: true, valid_until: expiresAt, payment_methods_enabled: ["credit_card", "pix"] } };
}
export function validateCheckoutUrl(value) {
  let url;
  try { url = new URL(value); } catch { fail("Link de pagamento inválido.", 502); }
  if (url.protocol !== "https:" || url.hostname !== "checkout.infinitepay.io" && url.hostname !== "pay.infinitepay.io" && url.hostname !== "buy.infinitepay.io" || url.username || url.password || url.port) fail("Link de pagamento inválido.", 502);
  return url.href;
}
// Candidate transport for an approved future deployment. No live switch exists in the test Worker.
export function infinitePayTransport(env, request = fetch) {
  if (env.ENABLE_LIVE_INFINITEPAY !== "yes" || !env.INFINITEPAY_API_KEY || !env.INFINITEPAY_HANDLE) fail("InfinitePay real bloqueada.", 503);
  async function post(path, payload) {
    const response = await request(API + path, { method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json", "X-Api-Key": env.INFINITEPAY_API_KEY },
      body: JSON.stringify({ ...payload, handle: env.INFINITEPAY_HANDLE }), signal: AbortSignal.timeout(12000) });
    if (!response.ok) fail("Não foi possível consultar a InfinitePay.", 502);
    return response.json();
  }
  return {
    async create(payload) { return validateCheckoutUrl((await post("/links", payload)).url); },
    async verify(order, event) {
      const slug = event?.slug ?? event?.invoice_slug, transaction = event?.transaction_nsu;
      if (event?.order_nsu !== order.id || !safeId(slug) || !safeId(transaction)) fail("Referência de pagamento inválida.");
      const data = await post("/payment_check", { order_nsu: order.id, slug, transaction_nsu: transaction });
      if (data.success !== true || data.paid !== true) return { status: "pending" };
      if (data.amount !== order.amountCents || !["pix", "credit_card"].includes(data.capture_method) ||
          !Number.isSafeInteger(data.paid_amount) || data.paid_amount < data.amount) fail("Pagamento incompatível com o pedido.", 409);
      return { status: "approved", transaction, slug, method: data.capture_method, paidCents: data.paid_amount };
    }
  };
}
