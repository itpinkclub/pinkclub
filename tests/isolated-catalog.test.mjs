import test from "node:test";
import assert from "node:assert/strict";
import {quote} from "../cloudflare/shipping.mjs";
import {testProject,firebaseToken} from "../cloudflare/firebase.mjs";
import {previewStore} from "../cloudflare/infinitepay-preview.mjs";
test("catalog read is public and token only goes to shipping sandbox",async()=>{
 const calls=[];
 const request=async(url,opts)=>{calls.push({url,opts});return Response.json(calls.length===1?{fields:{preco:{doubleValue:32.9},estoque:{integerValue:"5"},ativo:{booleanValue:true}}}:[{id:1,name:"Test shipping",price:12.2}]);};
 const result=await quote({MELHOR_ENVIO_SANDBOX_ACCESS_TOKEN:"fake"},[{id:"vela",quantity:2}],"01001000",request);
 assert.equal(result.subtotal,65.8);assert.equal(result.rates[0].price,12.2);
 assert.equal(calls[0].opts,undefined);assert.match(calls[0].url,/itpinkclub_catalogo/);
 assert.match(calls[1].url,/^https:\/\/sandbox\.melhorenvio\.com\.br\//);
 assert.equal(calls[1].opts.headers.Authorization,"Bearer fake");
});
test("production project and other credentials explicitly rejected",async()=>{
 assert.throws(()=>testProject({TEST_FIREBASE_PROJECT_ID:"itpinkclub-a786e"}));
 await assert.rejects(firebaseToken({TEST_FIREBASE_PROJECT_ID:"itpinkclub-test-1",TEST_FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({project_id:"itpinkclub-a786e",client_email:"not-real",private_key:"not-real"})}),/configuration/);
 let url;const store=await previewStore({TEST_FIREBASE_PROJECT_ID:"itpinkclub-test-1"},async(u)=>{url=u;return new Response(null,{status:404})},async()=>"fake");
 assert.equal(await store.get("order"),null);assert.match(url,/projects\/itpinkclub-test-1\/databases/);
});
