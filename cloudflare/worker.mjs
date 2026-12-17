import {checkout} from "./checkout.mjs";
import {previewCheckout} from "./infinitepay-preview.mjs";
import {quote} from "./shipping.mjs";
import {checkFirebase} from "./firebase.mjs";
import {dispatchLive,liveEnabled} from "./infinitepay-live.mjs";
export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/health/connections" && request.method === "GET") {
   const [firebase,asaas]=await Promise.all([
    checkFirebase(env).then(()=>({ok:true})).catch(e=>({ok:false,stage:/^(configuration|oauth_\d{3}|firestore_\d{3})$/.test(e.message)?e.message:e instanceof SyntaxError?"invalid_json":"credential_processing"})),
    (async()=>{if(!env.ASAAS_API_KEY)return false;const r=await fetch("https://api-sandbox.asaas.com/v3/payments?limit=1",{headers:{access_token:env.ASAAS_API_KEY,Accept:"application/json","User-Agent":"ItPinkClub-Test"}});return r.ok;})().catch(()=>false)
   ]);
   return Response.json({environment:"test",firebaseConnected:firebase.ok,firebaseDiagnostic:firebase.stage||"ok",asaasSandboxConnected:asaas,payments:"disabled"},{headers:{"Cache-Control":"no-store"}});
  }
  if (url.pathname === "/api/health" && request.method === "GET") {
   // Public health only reports configuration presence; no credential or database access.
   return Response.json({ok:true,environment:liveEnabled(env)?"production":"test",payments:liveEnabled(env)?"enabled":"disabled",firebaseConfigured:!!env.FIREBASE_SERVICE_ACCOUNT_JSON,asaasConfigured:!!env.ASAAS_API_KEY,shippingConfigured:!!env.MELHOR_ENVIO_SANDBOX_ACCESS_TOKEN},{headers:{"Cache-Control":"no-store"}});
  }
  if (url.pathname === "/api/health") return Response.json({ok:true,environment:"test",payments:"disabled"},{headers:{"Cache-Control":"no-store"}});
  if(url.pathname==="/api/checkout/shipping-quote"){
   const headers={"Cache-Control":"no-store"};
   if(request.method!=="POST")return Response.json({error:"Método não permitido."},{status:405,headers});
   try{const raw=await request.text();if(raw.length>16000)return Response.json({error:"Solicitação muito grande."},{status:413,headers});const body=JSON.parse(raw);return Response.json(await quote(env,body.items,body.cep,{production:liveEnabled(env)}),{headers});}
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
  if(["/api/checkout/infinitepay/live","/api/checkout/infinitepay/webhook","/api/checkout/infinitepay/confirm"].includes(url.pathname)){
   const headers={"Cache-Control":"no-store"};
   if(!liveEnabled(env))return Response.json({error:"Pagamentos reais desativados."},{status:503,headers});
   if(request.method!=="POST")return Response.json({error:"Método não permitido."},{status:405,headers});
   try{const raw=await request.text();if(raw.length>16000)return Response.json({error:"Solicitação muito grande."},{status:413,headers});
    const action=url.pathname.endsWith("/webhook")?"webhook":url.pathname.endsWith("/confirm")?"status":"create";
    const result=await dispatchLive(env,action,JSON.parse(raw),request.headers.get("Origin"));
    if(action==="webhook"&&result.status!=="approved")return Response.json({error:"Pagamento ainda não confirmado."},{status:400,headers});
    return Response.json(result,{headers});
   }catch(e){return Response.json({error:e.status?e.message:"Não foi possível processar o pagamento."},{status:e.status||(e instanceof SyntaxError?400:500),headers});}
  }
  if(url.pathname==="/api/checkout/create-preference"){
   const headers={"Cache-Control":"no-store"};
   if(request.method!=="POST")return Response.json({error:"Método não permitido."},{status:405,headers});
   if(env.ENABLE_INFINITEPAY_PREVIEW==="yes" || env.ENABLE_SANDBOX_CHECKOUT!=="yes")return Response.json({error:"Checkout de teste aguardando habilitação."},{status:503,headers});
   try{const raw=await request.text();if(raw.length>16000)return Response.json({error:"Solicitação muito grande."},{status:413,headers});return Response.json(await checkout(env,JSON.parse(raw)),{headers});}
   catch(e){return Response.json({error:e.status?e.message:"Falha no checkout de teste."},{status:e.status||500,headers});}
  }
  if (/^\/api(?:\/|$)/i.test(url.pathname)) return Response.json({error:"API em migração. Pagamentos desativados."},{status:503,headers:{"Cache-Control":"no-store"}});
  if (!["GET","HEAD"].includes(request.method)) return new Response("Method not allowed",{status:405});
  return env.ASSETS.fetch(request);
 }
};
// Trigger initial Cloudflare test deployment after enabling builds.


