import { quote } from "./shipping.mjs";
import { firebaseToken, testProject } from "./firebase.mjs";
import { fulfillmentStore } from "./fulfillment-test.mjs";
import { cents } from "./infinitepay.mjs";
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const hash = async value => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), b => b.toString(16).padStart(2,"0")).join("");
const validId = id => typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
const text = (v, max, min = 1) => { if (typeof v !== "string" || v.trim().length < min || v.trim().length > max) fail("Confira os dados fictícios do comprador e entrega."); return v.trim(); };
export async function previewStore(env, request = fetch, getToken = firebaseToken) {
  const collection = "https://firestore.googleapis.com/v1/projects/" + testProject(env) + "/databases/(default)/documents/itpinkclub_infinitepay_orders_test";
  const token = await getToken(env);
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  async function get(id) {
    const r = await request(collection + "/" + id, { headers });
    if (r.status === 404) return null;
    if (!r.ok) fail("Falha ao consultar pedido de teste.", 502);
    const d = await r.json();
    return { id, status: d.fields.status.stringValue, amountCents: Number(d.fields.amountCents.integerValue), updateTime: d.updateTime };
  }
  async function write(id, fields, precondition) {
    const r = await request(collection + "/" + id + "?" + precondition, { method: "PATCH", headers, body: JSON.stringify({ fields }) });
    if ([409, 412].includes(r.status)) return false;
    if (!r.ok) fail("Falha ao salvar pedido de teste.", 502);
    return true;
  }
  return {
    get,
    create: (id, amountCents) => write(id, { status: { stringValue: "simulated_pending" }, amountCents: { integerValue: String(amountCents) }, environment: { stringValue: "simulation" } }, "currentDocument.exists=false"),
    complete: order => write(order.id, { status: { stringValue: "simulated_paid" } }, "updateMask.fieldPaths=status&currentDocument.updateTime=" + encodeURIComponent(order.updateTime))
  };
}
export async function previewCheckout(env, body, deps = {}) {
  // This route cannot generate real charges, even if real credentials are present.
  if (env.ENABLE_INFINITEPAY_PREVIEW !== "yes") fail("Simulação de pagamento desativada.", 503);
  if (!body || typeof body !== "object") fail("Solicitação inválida.");
  const getStore = deps.store || (env.ENABLE_TEST_FULFILLMENT==="yes" ? fulfillmentStore : previewStore);
  if (body.action === "create") {
    const buyer = body.buyer || {}, address = body.address || {}, shipping = body.shipping || {};
    const name = text(buyer.name,100,2), email = text(buyer.email,150).toLowerCase(), phone = String(buyer.phone || "").replace(/\D/g,"");
    if (!/^\S+@\S+\.\S+$/.test(email) || !/^\d{10,11}$/.test(phone)) fail("Confira os dados fictícios do comprador.");
    const street = text(address.street,120), number = text(address.number,20), district = text(address.district,80), city = text(address.city,80), state = text(address.state,2,2);
    const complement = text(address.complement || "",80,0);
    if (!/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(state)) fail("UF inválida.");
    const q = await (deps.quote || quote)(env, body.items, shipping.cep);
    const rate = q.rates.find(r => r.id === String(shipping.id));
    if (!rate || rate.price !== Number(shipping.price) || q.subtotal !== Number(shipping.subtotal)) fail("Recalcule o frete antes de pagar.",409);
    const amountCents = cents(q.subtotal) + cents(rate.price);
    if (!Number.isSafeInteger(amountCents) || amountCents < 100) fail("Valor do pedido inválido.");
    // One stable order for identical cart, buyer and delivery; excludes payment method.
    // No personal data is stored in this simulation collection.
    const id = await hash(JSON.stringify([...(env.ENABLE_TEST_FULFILLMENT==="yes"?["fulfillment-v1"]:[]),name,email,phone,street,number,district,city,state,complement,q.cep, rate.id, cents(rate.price),cents(q.subtotal),body.items.map(i=>[String(i.id),Number(i.quantity)]).sort((a,b)=>a[0].localeCompare(b[0]))]));
    const store = await getStore(env);
    await store.create(id, amountCents,{items:body.items.map(i=>({id:String(i.id),quantity:Number(i.quantity)})),shippingCents:cents(rate.price),shippingDays:rate.days});
    const order = await store.get(id);
    if (!order || order.amountCents !== amountCents) fail("Pedido temporariamente indisponível.",409);
    return { environment:"simulation", order_id:id, status:order.status, amount_cents:amountCents };
  }
  if (!["status","simulate_paid"].includes(body.action) || !validId(body.order_id)) fail("Pedido inválido.");
  const store = await getStore(env);
  let order = await store.get(body.order_id);
  if (!order) fail("Pedido de teste não encontrado.",404);
  if(store.expire && order.status==="simulated_pending" && order.expiresAt<=Date.now()){await store.expire(order);order=await store.get(body.order_id);}
  if (body.action === "simulate_paid" && order.status === "simulated_pending") {
    await store.complete(order);
    order = await store.get(body.order_id);
    if (!["simulated_paid","simulated_expired"].includes(order?.status)) fail("Tente consultar o pedido novamente.",409);
  }
  return { environment:"simulation", order_id:order.id, status:order.status, amount_cents:order.amountCents };
}
