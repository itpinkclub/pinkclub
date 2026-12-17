import test from "node:test";
import assert from "node:assert/strict";
import {validatePolicy,planReservation,settlement,fulfillmentStore} from "../cloudflare/fulfillment-test.mjs";
import worker from "../cloudflare/worker.mjs";
const ready={mode:"ready",stock:8,reserved:2,leadDays:0};
const made={mode:"made_to_order",stock:0,reserved:0,leadDays:7};
const id="a".repeat(64);
test("pronta entrega e sob encomenda, sem estoque fictício para encomenda",()=>{
 const policies=new Map([["ready",ready],["made",made]]);
 assert.deepEqual(planReservation([{id:"ready",quantity:6},{id:"made",quantity:3}],policies),[{id:"ready",quantity:6,mode:"ready",leadDays:0},{id:"made",quantity:3,mode:"made_to_order",leadDays:7}]);
 assert.throws(()=>planReservation([{id:"ready",quantity:7}],policies),{status:409});
 assert.throws(()=>validatePolicy({id:"made",stock:0,mode:"made_to_order",leadDays:0}),{status:400});
});
test("baixa única de estoque e liberação do expirado",()=>{
 const items=[{id:"ready",quantity:2,mode:"ready"},{id:"made",quantity:3,mode:"made_to_order"}],policies=new Map([["ready",ready],["made",made]]);
 const o={items,status:"simulated_pending",expiresAt:1000};
 const paid=settlement(o,policies,"pay",999);
 assert.equal(paid.status,"simulated_paid");assert.equal(paid.changes[0].value.stock,6);assert.equal(paid.changes[0].value.reserved,0);assert.equal(paid.changes.length,1);
 assert.equal(settlement({...o,status:"simulated_paid"},policies,"pay",999),null);
 const expired=settlement(o,policies,"pay",1000);assert.equal(expired.status,"simulated_expired");assert.equal(expired.changes[0].value.stock,8);assert.equal(expired.changes[0].value.reserved,0);
 assert.equal(settlement(o,policies,"expire",999),null);
});
test("reserva grava pedido e estoque em mesmo commit com precondições",async()=>{
 const calls=[];
 const request=async(url,opts)=>{calls.push([url,opts]);if(url.endsWith(":commit"))return Response.json({});if(url.includes("orders_test"))return new Response(null,{status:404});return Response.json({name:"projects/itpinkclub-test-1/databases/(default)/documents/itpinkclub_fulfillment_test/ready",updateTime:"2026-12-17T12:00:00Z",fields:{mode:{stringValue:"ready"},stock:{integerValue:"8"},reserved:{integerValue:"2"},leadDays:{integerValue:"0"}}});};
 const store=await fulfillmentStore({TEST_FIREBASE_PROJECT_ID:"itpinkclub-test-1"},request,async()=>"fake");
 assert.equal(await store.create(id,13209,{items:[{id:"ready",quantity:3}],shippingCents:1209,shippingDays:2}),true);
 const [url,opts]=calls.at(-1),writes=JSON.parse(opts.body).writes;assert.match(url,/itpinkclub-test-1/);assert.equal(writes.length,2);assert.deepEqual(writes[0].currentDocument,{exists:false});assert.equal(writes[1].currentDocument.updateTime,"2026-12-17T12:00:00Z");assert.equal(writes[1].update.fields.reserved.integerValue,"5");
});
test("painel e disponibilidade falham fechados sem proteção de teste",async()=>{
 const req=new Request("https://example.com/api/test/fulfillment");
 assert.equal((await worker.fetch(req,{ENABLE_TEST_FULFILLMENT:"yes"})).status,503);
 assert.equal((await worker.fetch(req,{ENABLE_TEST_FULFILLMENT:"yes",REQUIRE_TEST_ACCESS:"yes",TEST_ACCESS_PASSWORD:"0123456789abcdef"})).status,401);
});
