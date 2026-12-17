import test from "node:test";
import assert from "node:assert/strict";
import { makeLinkPayload, infinitePayTransport, validateCheckoutUrl } from "../cloudflare/infinitepay.mjs";
import { previewCheckout } from "../cloudflare/infinitepay-preview.mjs";
import worker from "../cloudflare/worker.mjs";
const input={action:"create",items:[{id:"vela",quantity:2}],buyer:{name:"Teste Cliente",email:"fake@example.com",phone:"11999999999"},address:{street:"Rua fictícia",number:"1",district:"Centro",city:"Teste",state:"SP"},shipping:{cep:"01001000",id:"1",subtotal:65.8,price:12.2}};
const env={ENABLE_INFINITEPAY_PREVIEW:"yes"};
function fixture(){
 const records=new Map();
 const store={get:async id=>records.get(id)||null,create:async(id,amountCents)=>{if(records.has(id))return false;records.set(id,{id,amountCents,status:"simulated_pending"});return true;},complete:async order=>{records.set(order.id,{...order,status:"simulated_paid"});return true;}};
 return {records,deps:{store:async()=>store,quote:async()=>({cep:"01001000",subtotal:65.8,rates:[{id:"1",price:12.2}]})}};
}
test("simulador desativado por padrão, mesmo com credencial real",async()=>{
 await assert.rejects(previewCheckout({INFINITEPAY_API_KEY:"fake"},input),e=>e.status===503);
 assert.throws(()=>infinitePayTransport({},()=>{throw Error("network");}),e=>e.status===503);
});
test("frete e produtos vêm do servidor; alterações de valor são recusadas",async()=>{
 const {deps}=fixture();
 await assert.rejects(previewCheckout(env,{...input,shipping:{...input.shipping,price:0}},deps),e=>e.status===409);
 await assert.rejects(previewCheckout(env,{...input,shipping:{...input.shipping,subtotal:1}},deps),e=>e.status===409);
});
test("Pix/cartão, reenvio concorrente e confirmação repetida usam um único pedido simulado",async()=>{
 const {records,deps}=fixture();
 const [a,b]=await Promise.all([previewCheckout(env,{...input,method:"pix"},deps),previewCheckout(env,{...input,method:"card"},deps)]);
 assert.equal(a.order_id,b.order_id);assert.equal(records.size,1);assert.equal(a.amount_cents,7800);
 assert.equal(a.status,"simulated_pending");
 const complete={action:"simulate_paid",order_id:a.order_id};
 await Promise.all([previewCheckout(env,complete,deps),previewCheckout(env,complete,deps)]);
 assert.equal((await previewCheckout(env,{action:"status",order_id:a.order_id},deps)).status,"simulated_paid");
 assert.equal((await previewCheckout(env,input,deps)).status,"simulated_paid");
 assert.equal(records.size,1);
});
test("pedido desconhecido ou inválido não pode mudar de estado",async()=>{
 const {deps}=fixture();
 await assert.rejects(previewCheckout(env,{action:"simulate_paid",order_id:"invalid"},deps),e=>e.status===400);
 await assert.rejects(previewCheckout(env,{action:"simulate_paid",order_id:"a".repeat(64)},deps),e=>e.status===404);
});
test("payload usa centavos, Pix e cartão juntos, link de uso único",()=>{
 const p=makeLinkPayload({orderId:"order_123",subtotal:6580,shipping:1220,origin:"https://example.com",expiresAt:"2027-01-01T00:00:00Z"});
 assert.equal(p.items.reduce((sum,i)=>sum+i.price*i.quantity,0),7800);
 assert.deepEqual(p.options.payment_methods_enabled,["credit_card","pix"]);assert.equal(p.options.single_payment,true);
 assert.throws(()=>makeLinkPayload({orderId:"x",subtotal:1,shipping:0,origin:"https://example.com"}));
 assert.throws(()=>validateCheckoutUrl("https://checkout.infinitepay.io.evil.com/x"));
});
test("transporte futuro usa endpoints fixos e valida confirmação e valor original, não taxa",async()=>{
 const calls=[];let result={url:"https://checkout.infinitepay.io/test"};
 const transport=infinitePayTransport({ENABLE_LIVE_INFINITEPAY:"yes",INFINITEPAY_API_KEY:"fake",INFINITEPAY_HANDLE:"fake"},async(url,opts)=>{
  calls.push({url,opts});return Response.json(result);
 });
 assert.equal(await transport.create({items:[]}),result.url);
 const order={id:"order_123",amountCents:7800},event={order_nsu:order.id,invoice_slug:"abc",transaction_nsu:"tx-123"};
 result={success:true,paid:true,amount:7800,paid_amount:8000,capture_method:"credit_card"};
 assert.equal((await transport.verify(order,event)).status,"approved");
 assert.equal(calls[1].url,"https://api.checkout.infinitepay.io/payment_check");
 assert.equal(JSON.parse(calls[1].opts.body).slug,"abc");
 await assert.rejects(transport.verify(order,{...event,order_nsu:"other"}),e=>e.status===400);
 result={...result,amount:1};await assert.rejects(transport.verify(order,event),e=>e.status===409);
 result={success:true,paid:false};assert.equal((await transport.verify(order,event)).status,"pending");
});
test("Worker não chama rede real, bloqueia webhook e origem externa",async()=>{
 const req=(path,origin="https://example.com")=>new Request("https://example.com"+path,{method:"POST",headers:{Origin:origin},body:"{}"});
 assert.equal((await worker.fetch(req("/api/checkout/infinitepay"),{})).status,503);
 assert.equal((await worker.fetch(req("/api/checkout/infinitepay","https://other.com"),env)).status,403);
 assert.equal((await worker.fetch(req("/api/checkout/infinitepay/webhook"),env)).status,503);
 assert.equal((await worker.fetch(req("/api/checkout/create-preference"),{...env,ENABLE_SANDBOX_CHECKOUT:"yes"})).status,503);
});
