import {test} from "node:test";
import assert from "node:assert/strict";
import {createLiveOrder,verifyLiveOrder,dispatchLive,liveEnabled} from "../cloudflare/infinitepay-live.mjs";
import {validateCheckoutUrl} from "../cloudflare/infinitepay.mjs";
const first="c0ffee00-0000-4000-8000-000000000001",second="c0ffee00-0000-4000-8000-000000000002";
const body=id=>({intent_id:id,items:[{id:"vela",quantity:2}],buyer:{name:"Pessoa Teste",email:"teste@example.com",phone:"11999999999"},address:{street:"Rua fictícia",number:"1",district:"Centro",city:"São Paulo",state:"SP"},shipping:{cep:"01001000",id:"1",price:12.09,subtotal:120}});
const q={environment:"production",provisional:false,subtotal:120,rates:[{id:"1",price:12.09}]};
const event=id=>({order_nsu:id,slug:"slug",transaction_nsu:"transaction"});
const setup=()=>{
 const orders=new Map(),transactions=new Set(); let count=0,paid=true,uncertain=false;
 const store={async get(id){return orders.has(id)?{...orders.get(id)}:null;},async create(o){if(orders.has(o.id))return false;orders.set(o.id,{...o,version:1});return true;},async update(o,p){const latest=orders.get(o.id);if(latest.version!==o.version)return false;orders.set(o.id,{...latest,...p,version:latest.version+1});return true;},async approve(o,p){if(transactions.has(p.transaction)||orders.get(o.id).version!==o.version)return false;transactions.add(p.transaction);return this.update(o,{status:"approved",paymentTransaction:p.transaction});}};
 const provider={async create(){count++;if(uncertain)throw Error("timeout");return "https://checkout.infinitepay.com.br/fake";},async verify(){return paid?{status:"approved",transaction:"transaction",paidCents:13209,slug:"slug",method:"pix"}:{status:"pending"};}};
 return {store,provider,origin:"https://example.com",shippingQuote:async()=>q,count:()=>count,unpaid:()=>{paid=false;},uncertain:()=>{uncertain=true;}};
};
test("trava real não pode ser aberta apenas com variáveis",async()=>{
 const env={ENABLE_LIVE_INFINITEPAY:"yes",ENABLE_PRODUCTION_SHIPPING:"yes",INFINITEPAY_API_KEY:"fake"};
 assert.equal(liveEnabled(env),false);
 await assert.rejects(dispatchLive(env,"create",body(first),"https://example.com"),{status:503});
});
test("simultaneidade e reenvio da mesma intenção criam um único link",async()=>{
 const d=setup();
 const results=await Promise.allSettled([createLiveOrder(body(first),d),createLiveOrder(body(first),d)]);
 assert.ok(results.some(r=>r.status==="fulfilled"));
 assert.equal(d.count(),1);
 assert.equal((await createLiveOrder(body(first),d)).checkout_url,"https://checkout.infinitepay.com.br/fake");
 const changed=body(first);changed.buyer.name="Outro comprador";
 await assert.rejects(createLiveOrder(changed,d),{status:409});
});
test("falha ambígua não autoriza outro link",async()=>{
 const d=setup();d.uncertain();
 await assert.rejects(createLiveOrder(body(first),d),{status:502});
 await assert.rejects(createLiveOrder(body(first),d),{status:409});
 assert.equal(d.count(),1);
});
test("frete sandbox, provisório ou divergente é recusado",async()=>{
 for(const quote of [{...q,environment:"sandbox"},{...q,provisional:true},{...q,subtotal:100}]){
  const d=setup();d.shippingQuote=async()=>quote;
  await assert.rejects(createLiveOrder(body(first),d),{status:409});
  assert.equal(d.count(),0);
 }
});
test("webhook não aprova sem confirmação do provedor",async()=>{
 const d=setup();await createLiveOrder(body(first),d);d.unpaid();
 assert.equal((await verifyLiveOrder({...event(first),paid:true},{...d})).status,"pending");
 assert.equal((await d.store.get(first)).status,"pending");
});
test("confirmação repetida é idempotente; transação não pode pagar outro pedido",async()=>{
 const d=setup();await createLiveOrder(body(first),d);await createLiveOrder(body(second),d);
 assert.equal((await verifyLiveOrder(event(first),d)).status,"approved");
 assert.equal((await verifyLiveOrder(event(first),d)).status,"approved");
 await assert.rejects(verifyLiveOrder(event(second),d),{status:409});
 assert.equal((await d.store.get(second)).status,"pending");
});
test("host oficial permitido e domínios parecidos recusados",()=>{
 assert.equal(validateCheckoutUrl("https://checkout.infinitepay.com.br/x"),"https://checkout.infinitepay.com.br/x");
 assert.throws(()=>validateCheckoutUrl("https://checkout.infinitepay.com.br.evil.example/x"));
});
