import {checkFirebase} from "./firebase.mjs";
export default {
 async fetch(request, env) {
  const url = new URL(request.url);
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
