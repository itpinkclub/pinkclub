export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/api/health") return Response.json({ok:true,environment:"test",payments:"disabled"},{headers:{"Cache-Control":"no-store"}});
  if (/^\/api(?:\/|$)/i.test(url.pathname)) return Response.json({error:"API em migração. Pagamentos desativados."},{status:503,headers:{"Cache-Control":"no-store"}});
  if (!["GET","HEAD"].includes(request.method)) return new Response("Method not allowed",{status:405});
  return env.ASSETS.fetch(request);
 }
};
// Trigger initial Cloudflare test deployment after enabling builds.
