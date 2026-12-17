import {checkout} from "./checkout.mjs";
import {previewCheckout} from "./infinitepay-preview.mjs";
import {quote} from "./shipping.mjs";
import {fulfillmentStore} from "./fulfillment-test.mjs";
import {checkFirebase} from "./firebase.mjs";
async function testAccess(request, env) {
  // This isolated Worker fails closed until a private secret is configured.
  const secret=env.TEST_ACCESS_PASSWORD;
  const headers={"Cache-Control":"no-store"};
  if(typeof secret!=="string" || secret.length<16 || !/^[!-~]+$/.test(secret))
   return new Response("Ambiente de testes privado. Configure TEST_ACCESS_PASSWORD.",{status:503,headers});
  let credentials="";
  try { const header=request.headers.get("Authorization")||""; if(header.startsWith("Basic ")&&header.length<2048)credentials=atob(header.slice(6)); } catch {}
  const encoder=new TextEncoder();
  const [actual,expected]=await Promise.all([credentials,"itpink:"+secret].map(v=>crypto.subtle.digest("SHA-256",encoder.encode(v))));
  const x=new Uint8Array(actual),y=new Uint8Array(expected);let diff=0;
  for(let i=0;i<x.length;i++)diff|=x[i]^y[i];
  if(diff!==0)return new Response("Acesso exclusivo para testes.",{status:401,headers:{...headers,"WWW-Authenticate":'Basic realm="It Pink Club Testes"'}});
  return null;
}
export default {
 async fetch(request, env) {
  if(env.REQUIRE_TEST_ACCESS==="yes"){const blocked=await testAccess(request,env);if(blocked)return blocked;}
  const url = new URL(request.url);
  if(env.ENABLE_TEST_FULFILLMENT==="yes" && ["/admin","/admin.html"].includes(url.pathname)) return Response.redirect(url.origin+"/admin-test.html",302);
  if(url.pathname==="/admin-test.html" && (env.REQUIRE_TEST_ACCESS!=="yes"||env.ENABLE_TEST_FULFILLMENT!=="yes"))return new Response("Painel isolado desativado.",503);
  if(["/api/test/fulfillment","/api/test/availability"].includes(url.pathname)){
   const headers={"Cache-Control":"private, no-store"};
   if(env.REQUIRE_TEST_ACCESS!=="yes"||env.ENABLE_TEST_FULFILLMENT!=="yes")return Response.json({error:"Painel de testes desativado."},{status:503,headers});
   try{
    if(!["GET","POST"].includes(request.method))return Response.json({error:"Método inválido."},{status:405,headers});
    if(request.method==="POST"&&request.headers.get("Origin")!==url.origin)return Response.json({error:"Origem inválida."},{status:403,headers});
    const store=await fulfillmentStore(env);
    if(url.pathname==="/api/test/availability"){if(request.method!=="GET")return Response.json({error:"Método inválido."},{status:405,headers});return Response.json({products:await store.products()},{headers});}
    if(request.method==="GET")return Response.json({products:await store.products(),orders:await store.orders()},{headers});
    const raw=await request.text();if(raw.length>16000)return Response.json({error:"Solicitação grande demais."},{status:413,headers});
    const body=JSON.parse(raw);
    if(body.action==="configure")await store.configure(body);
    else if(body.action==="advance")await store.advance(body.id,body.next);
    else return Response.json({error:"Ação inválida."},{status:400,headers});
    return Response.json({ok:true},{headers});
   }catch(e){return Response.json({error:e.status?e.message:"Falha no painel de testes."},{status:e.status||500,headers});}
  }
  if (url.pathname === "/api/health/connections" && request.method === "GET") {
   const [firebase,asaas]=await Promise.all([
    checkFirebase(env).then(()=>({ok:true})).catch(e=>({ok:false,stage:/^(configuration(?:_[a-z_]+)?|oauth_\d{3}|firestore_\d{3})$/.test(e.message)?e.message:e instanceof SyntaxError?"invalid_json":"credential_processing"})),
    (async()=>{if(!env.ASAAS_API_KEY)return false;const r=await fetch("https://api-sandbox.asaas.com/v3/payments?limit=1",{headers:{access_token:env.ASAAS_API_KEY,Accept:"application/json","User-Agent":"ItPinkClub-Test"}});return r.ok;})().catch(()=>false)
   ]);
   return Response.json({environment:"test",firebaseConnected:firebase.ok,firebaseDiagnostic:firebase.stage||"ok",asaasSandboxConnected:asaas,payments:"disabled"},{headers:{"Cache-Control":"no-store"}});
  }
  if (url.pathname === "/api/health" && request.method === "GET") {
   // Public health only reports configuration presence; no credential or database access.
   return Response.json({ok:true,environment:"test",payments:"disabled",firebaseConfigured:!!env.TEST_FIREBASE_SERVICE_ACCOUNT_JSON&&!!env.TEST_FIREBASE_PROJECT_ID,asaasConfigured:!!env.ASAAS_API_KEY,shippingConfigured:!!env.MELHOR_ENVIO_SANDBOX_ACCESS_TOKEN,fulfillmentTest:env.ENABLE_TEST_FULFILLMENT==="yes"},{headers:{"Cache-Control":"no-store"}});
  }
  if (url.pathname === "/api/health") return Response.json({ok:true,environment:"test",payments:"disabled"},{headers:{"Cache-Control":"no-store"}});
  if(url.pathname==="/api/checkout/shipping-quote"){
   const headers={"Cache-Control":"no-store"};
   if(request.method!=="POST")return Response.json({error:"Método não permitido."},{status:405,headers});
   try{const raw=await request.text();if(raw.length>16000)return Response.json({error:"Solicitação muito grande."},{status:413,headers});const body=JSON.parse(raw);return Response.json(await quote(env,body.items,body.cep),{headers});}
   catch(e){return Response.json({error:e.status?e.message:"Não foi possível consultar o frete."},{status:e.status||400,headers});}
  }
  if(url.pathname==="/api/checkout/infinitepay"){
   const headers={"Cache-Control":"no-store"};
   if(request.method!=="POST")return Response.json({error:"Método não permitido."},{status:405,headers});
   if(env.ENABLE_INFINITEPAY_PREVIEW!=="yes")return Response.json({error:"Simulação desativada."},{status:503,headers});
   if(request.headers.get("Origin")!==url.origin)return Response.json({error:"Origem inválida."},{status:403,headers});
   try { const raw=await request.text(); if(raw.length>16000)return Response.json({error:"Solicitação muito grande."},{status:413,headers});
    return Response.json(await previewCheckout(env,JSON.parse(raw)),{headers});
   } catch(e) { return Response.json({error:e.status?e.message:"Não foi possível processar o teste."},{status:e.status||(e instanceof SyntaxError?400:500),headers}); }
  }
  // No real confirmation or webhook is wired until an approved production integration.
  if(url.pathname==="/api/checkout/infinitepay/webhook")return Response.json({error:"Pagamentos reais desativados."},{status:503,headers:{"Cache-Control":"no-store"}});
  if(url.pathname==="/api/checkout/create-preference"){
   const headers={"Cache-Control":"no-store"};
   if(request.method!=="POST")return Response.json({error:"Método não permitido."},{status:405,headers});
   if(env.ENABLE_INFINITEPAY_PREVIEW==="yes" || env.ENABLE_SANDBOX_CHECKOUT!=="yes")return Response.json({error:"Checkout de teste aguardando habilitação."},{status:503,headers});
   try{const raw=await request.text();if(raw.length>16000)return Response.json({error:"Solicitação muito grande."},{status:413,headers});return Response.json(await checkout(env,JSON.parse(raw)),{headers});}
   catch(e){return Response.json({error:e.status?e.message:"Falha no checkout de teste."},{status:e.status||500,headers});}
  }
  if (/^\/api(?:\/|$)/i.test(url.pathname)) return Response.json({error:"API em migração. Pagamentos desativados."},{status:503,headers:{"Cache-Control":"no-store"}});
  if (!["GET","HEAD"].includes(request.method)) return new Response("Method not allowed",{status:405});
  const asset=await env.ASSETS.fetch(request);
  if(env.REQUIRE_TEST_ACCESS!=="yes")return asset;
  const headers=new Headers(asset.headers); headers.set("Cache-Control","private, no-store");
  return new Response(asset.body,{status:asset.status,statusText:asset.statusText,headers});
 }
};
// Trigger initial Cloudflare test deployment after enabling builds.

