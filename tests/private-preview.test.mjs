import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/worker.mjs";
const env={REQUIRE_TEST_ACCESS:"yes",TEST_ACCESS_PASSWORD:"fake-test-password-123",ASSETS:{fetch:async()=>new Response("asset")}};
const req=(path,credential)=>new Request("https://example.com"+path,{headers:credential?{Authorization:"Basic "+btoa(credential)}:{}});
test("isolated worker denies assets and API without credentials",async()=>{
 assert.equal((await worker.fetch(req("/"),env)).status,401);
 assert.equal((await worker.fetch(req("/api/health"),env)).status,401);
 assert.equal((await worker.fetch(req("/"),{...env,TEST_ACCESS_PASSWORD:""})).status,503);
 assert.equal((await worker.fetch(req("/","itpink:wrong"),env)).status,401);
});
test("correct password unlocks private assets but payment remains disabled",async()=>{
 const credential="itpink:"+env.TEST_ACCESS_PASSWORD;
 const asset=await worker.fetch(req("/",credential),env);
 assert.equal(asset.status,200); assert.equal(asset.headers.get("Cache-Control"),"private, no-store");
 const health=await worker.fetch(req("/api/health",credential),env);
 assert.equal((await health.json()).payments,"disabled");
});
