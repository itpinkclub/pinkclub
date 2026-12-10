import {checkFirebase} from "./firebase.mjs";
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
   return Response.json({ok:true,environment:"test",payments:"disabled",firebaseConfigured:!!env.FIREBASE_SERVICE_ACCOUNT_JSON,asaasConfigured:!!env.ASAAS_API_KEY},{headers:{"Cache-Control":"no-store"}});
  }
  if (url.pathname === "/api/health") return Response.json({ok:true,environment:"test",payments:"disabled"},{headers:{"Cache-Control":"no-store"}});
  if (/^\/api(?:\/|$)/i.test(url.pathname)) return Response.json({error:"API em migração. Pagamentos desativados."},{status:503,headers:{"Cache-Control":"no-store"}});
  if (!["GET","HEAD"].includes(request.method)) return new Response("Method not allowed",{status:405});
  return env.ASSETS.fetch(request);
 }
};
// Trigger initial Cloudflare test deployment after enabling builds.
