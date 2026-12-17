import {makeLinkPayload, infinitePayTransport, cents, validateCheckoutUrl} from "./infinitepay.mjs";
import {quote} from "./shipping.mjs";
import {firebaseToken} from "./firebase.mjs";
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const uuid=id=>typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const ref=v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const digest=async input=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input))),b=>b.toString(16).padStart(2,"0")).join("");
const field=(value,max,min=1)=>{if(typeof value!=="string"||value.trim().length<min||value.trim().length>max)fail("Confira os dados do comprador e entrega.");return value.trim();};
const root="projects/itpinkclub-a786e/databases/(default)";
const documents=root+"/documents";
const base="https://firestore.googleapis.com/v1/"+documents;
const orders="itpinkclub_infinitepay_orders";
const txns="itpinkclub_infinitepay_transactions";
// A code review and explicit authorization are required before this can be changed.
// Even credentials and runtime flags cannot bypass this release lock.
export const LIVE_RELEASE_REVIEWED=false;
export const liveEnabled=env=>LIVE_RELEASE_REVIEWED&&env.ENABLE_LIVE_INFINITEPAY==="yes"&&env.ENABLE_PRODUCTION_SHIPPING==="yes";
export function liveOrigin(env){let url;try{url=new URL(env.LIVE_CHECKOUT_ORIGIN);}catch{fail("Origem não configurada.",503);}
 if(url.protocol!=="https:"||url.origin!==env.LIVE_CHECKOUT_ORIGIN||url.username||url.password)fail("Origem de produção inválida.",503);
 return url.origin;
}
function encode(record){return Object.fromEntries(Object.entries(record).filter(([,v])=>v!==undefined).map(([k,v])=>[k,typeof v==="number"?{integerValue:String(v)}:{stringValue:typeof v==="string"?v:JSON.stringify(v)}]));}
function decode(data){const r=Object.fromEntries(Object.entries(data.fields||{}).map(([k,v])=>[k,v.integerValue!==undefined?Number(v.integerValue):v.stringValue]));return {...r,version:data.updateTime};}
export async function liveStore(env,request=fetch,tokenProvider=firebaseToken){
 const token=await tokenProvider(env);
 const headers={Authorization:"Bearer "+token,"Content-Type":"application/json"};
 async function get(id){const r=await request(base+"/"+orders+"/"+id,{headers});if(r.status===404)return null;if(!r.ok)fail("Não foi possível consultar o pedido.",502);return decode(await r.json());}
 async function commit(writes){
  const r=await request(base+":commit",{method:"POST",headers,body:JSON.stringify({writes})});
  if(r.ok)return true;
  if([409,412].includes(r.status))return false;
  const err=await r.json().catch(()=>({}));
  if(["ALREADY_EXISTS","FAILED_PRECONDITION","ABORTED"].includes(err.error?.status))return false;
  fail("Não foi possível registrar o pedido.",502);
 }
 return {get,
  create:order=>commit([{update:{name:documents+"/"+orders+"/"+order.id,fields:encode(order)},currentDocument:{exists:false}}]),
  update:(order,patch)=>commit([{update:{name:documents+"/"+orders+"/"+order.id,fields:encode(patch)},updateMask:{fieldPaths:Object.keys(patch)},currentDocument:{updateTime:order.version}}]),
  async approve(order,payment){
   const txnId=await digest(payment.transaction);
   const patch={status:"approved",paymentTransaction:payment.transaction,paymentSlug:payment.slug,paymentMethod:payment.method,paidCents:payment.paidCents,paidAt:new Date().toISOString()};
   return commit([
    {update:{name:documents+"/"+txns+"/"+txnId,fields:encode({orderId:order.id,transaction:payment.transaction})},currentDocument:{exists:false}},
    {update:{name:documents+"/"+orders+"/"+order.id,fields:encode(patch)},updateMask:{fieldPaths:Object.keys(patch)},currentDocument:{updateTime:order.version}}
   ]);
  }
 };
}
export function normalizeOrder(body){
 if(!uuid(body?.intent_id))fail("Identificador de pedido inválido.");
 if(!Array.isArray(body.items)||!body.items.length||body.items.length>20)fail("Carrinho inválido.");
 const seen=new Set(),items=body.items.map(i=>{
  const id=field(i?.id,150),quantity=Number(i?.quantity);
  if(id.includes("/")||id==="."||id===".."||seen.has(id)||!Number.isInteger(quantity)||quantity<1||quantity>20)fail("Produto ou quantidade inválida.");
  seen.add(id);return{id,quantity};
 }).sort((a,b)=>a.id.localeCompare(b.id));
 const b=body.buyer||{},a=body.address||{},s=body.shipping||{};
 const buyer={name:field(b.name,100,2),email:field(b.email,150).toLowerCase(),phone:String(b.phone||"").replace(/\D/g,"")};
 const address={street:field(a.street,120),number:field(a.number,20),complement:field(a.complement||"",80,0),district:field(a.district,80),city:field(a.city,80),state:field(a.state,2,2),cep:String(s.cep||"").replace(/\D/g,"")};
 if(!/^\S+@\S+\.\S+$/.test(buyer.email)||!/^\d{10,11}$/.test(buyer.phone)||!/^\d{8}$/.test(address.cep)||! /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(address.state))fail("Confira os dados de entrega.");
 const shipping={id:String(s.id||""),priceCents:cents(s.price),subtotalCents:cents(s.subtotal)};
 if(!ref(shipping.id)||!Number.isSafeInteger(shipping.priceCents)||shipping.priceCents<0||!Number.isSafeInteger(shipping.subtotalCents)||shipping.subtotalCents<100)fail("Frete ou valor inválido.");
 return {id:body.intent_id.toLowerCase(),items,buyer,address,shipping};
}
function response(order){
 const result={environment:"production",order_id:order.id,status:order.status};
 if(order.status==="pending"&&order.checkoutUrl&&Date.parse(order.expiresAt)>Date.now())result.checkout_url=validateCheckoutUrl(order.checkoutUrl);
 else if(order.status==="pending")result.status="expired";
 return result;
}
export async function createLiveOrder(body,{store,provider,shippingQuote,origin,now=()=>Date.now()}){
 const input=normalizeOrder(body);
 const {id,...contents}=input;
 const fingerprint=await digest(JSON.stringify(contents));
 let existing=await store.get(id);
 if(existing){
  if(existing.fingerprint!==fingerprint)fail("Este pedido já possui dados diferentes. Não repita o pagamento.",409);
  if(["creating","creation_uncertain"].includes(existing.status))fail("Pedido em análise. Não gere outro link.",409);
  return response(existing);
 }
 const q=await shippingQuote(input.items,input.address.cep);
 const rate=q.rates.find(r=>String(r.id)===input.shipping.id);
 if(q.environment!=="production"||q.provisional!==false||!rate||cents(rate.price)!==input.shipping.priceCents||cents(q.subtotal)!==input.shipping.subtotalCents)fail("Recalcule o frete real antes de pagar.",409);
 const amountCents=input.shipping.priceCents+input.shipping.subtotalCents;
 const expiresAt=new Date(now()+30*60*1000).toISOString();
 const payload=makeLinkPayload({orderId:id,subtotal:input.shipping.subtotalCents,shipping:input.shipping.priceCents,origin,expiresAt});
 // The address stays on the store order. Do not ask the payment page to change the delivery address.
 const order={id,fingerprint,amountCents,expiresAt,status:"creating",provider:"infinitepay",environment:"production",createdAt:new Date(now()).toISOString(),orderData:JSON.stringify({...contents,shippingRate:rate}),linkPayload:JSON.stringify(payload)};
 if(!await store.create(order)){
  existing=await store.get(id);
  if(existing?.fingerprint===fingerprint&&existing.status==="pending")return response(existing);
  fail("Pedido já está em processamento. Não gere outro link.",409);
 }
 const saved=await store.get(id);
 if(!saved)fail("Pedido não confirmado no banco. Não gere outro link.",502);
 try{
  const checkoutUrl=validateCheckoutUrl(await provider.create(payload));
  if(!await store.update(saved,{status:"pending",checkoutUrl}))fail("Link em conciliação. Não gere outro.",409);
  return response({...saved,status:"pending",checkoutUrl});
 }catch(e){
  // A timeout can mean the link was already generated. Never retry the provider automatically.
  await store.update(saved,{status:"creation_uncertain"}).catch(()=>{});
  fail("Não foi possível confirmar a criação do link. Confira o pedido antes de tentar outro.",502);
 }
}
export async function verifyLiveOrder(event,{store,provider}){
 if(!uuid(event?.order_nsu)||!ref(event?.slug??event?.invoice_slug)||!ref(event?.transaction_nsu))fail("Referência inválida.");
 const id=event.order_nsu.toLowerCase(),order=await store.get(id);
 if(!order||order.provider!=="infinitepay"||order.environment!=="production")fail("Pedido não encontrado.",404);
 if(order.status==="approved"){
  if(order.paymentTransaction!==event.transaction_nsu)fail("Transação diferente para pedido já confirmado.",409);
  return {status:"approved",order_id:id};
 }
 if(!["pending","creating","creation_uncertain"].includes(order.status))fail("Pedido não está disponível para confirmação.",409);
 const verified=await provider.verify(order,{...event,order_nsu:id});
 if(verified.status!=="approved")return{status:"pending",order_id:id};
 if(!await store.approve(order,verified)){
  const latest=await store.get(id);
  if(latest?.status!=="approved"||latest.paymentTransaction!==verified.transaction)fail("Confirmação concorrente ou transação já usada. Reconciliar manualmente.",409);
 }
 return {status:"approved",order_id:id};
}
export async function dispatchLive(env,action,body,requestOrigin){
 if(!liveEnabled(env))fail("Pagamentos reais desativados.",503);
 const origin=liveOrigin(env);
 if(action!=="webhook"&&requestOrigin!==origin)fail("Origem inválida.",403);
 const store=await liveStore(env),provider=infinitePayTransport(env);
 if(action==="create")return createLiveOrder(body,{store,provider,origin,shippingQuote:(items,cep)=>quote(env,items,cep,{production:true})});
 if(action==="status"||action==="webhook")return verifyLiveOrder(body,{store,provider});
 fail("Ação inválida.");
}
