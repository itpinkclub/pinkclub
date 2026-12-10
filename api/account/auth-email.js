const { getAdminDb } = require("../../lib/shared/firebase-admin");
const { getAuth } = require("firebase-admin/auth");
const crypto = require("node:crypto");
const adminUid = "WMp3gvu3zuegZLDAuqTPLQUDVJ62";
const normalize = v => String(v || "").trim().toLowerCase();
const escape = v => String(v||"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function template(action, name, link){
  const verify=action==="verify";
  const subject=verify?"Confirme seu e-mail | It Pink Club":"Redefina sua senha | It Pink Club";
  const title=verify?"Bem-vinda à It Pink Club!":"Vamos recuperar sua senha?";
  const copy=verify?"Confirme seu e-mail para aproveitar sua conta na It Pink Club.":"Recebemos uma solicitação para redefinir a senha da sua conta.";
  const button=verify?"Confirmar meu e-mail":"Redefinir minha senha";
  const greeting=name?"Olá, "+name+"!":"Olá!";
  const html='<div lang="pt-BR" style="margin:0;background:#fbefe7;padding:24px 12px;font-family:Arial,sans-serif;color:#603a2d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;margin:auto;background:#fffaf6;border-radius:16px;overflow:hidden"><tr><td align="center" style="padding:24px;background:#f5e0d6"><img width="56" height="56" alt="" src="https://itpinkclub.github.io/pinkclub/images/lotus.png" style="display:block;margin:auto"><div style="font:32px Georgia,serif">It Pink Club</div><div style="font-size:10px;letter-spacing:2px">AROMAS QUE ENCANTAM</div></td></tr><tr><td style="padding:30px"><h1 style="font:28px Georgia,serif;margin:0 0 24px">'+escape(title)+'</h1><p>'+escape(greeting)+'</p><p style="line-height:1.6">'+escape(copy)+'</p><p style="text-align:center;margin:28px 0"><a href="'+escape(link)+'" style="display:inline-block;padding:14px 24px;border-radius:28px;background:#ad6c60;color:#fff;text-decoration:none;font-weight:bold">'+escape(button)+'</a></p><p style="font-size:13px;line-height:1.5">Se você não solicitou esta ação, ignore este e-mail.</p><p style="font:italic 19px Georgia,serif;margin-top:28px">Com carinho, It Pink Club ♡</p></td></tr></table></div>';
  return {subject,html,text:greeting+"\n\n"+copy+"\n"+button+": "+link+"\n\nSe você não solicitou esta ação, ignore este e-mail.\nCom carinho, It Pink Club."};
}
module.exports=async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Método não permitido."});}
  const allow=normalize(process.env.ITPINK_EMAIL_TEST_RECIPIENT);
  const enabled=process.env.ITPINK_CUSTOM_EMAIL_PREVIEW==="enabled"&&process.env.VERCEL_ENV!=="production"&&(!process.env.VERCEL_GIT_COMMIT_REF||process.env.VERCEL_GIT_COMMIT_REF==="itpinkclub-homepage-visual-test")&&process.env.RESEND_API_KEY&&process.env.ITPINK_EMAIL_FROM&&allow;
  if(!enabled)return res.status(503).json({code:"CUSTOM_EMAIL_NOT_CONFIGURED"});
  const action=req.body?.action;
  if(!["verify","reset"].includes(action))return res.status(400).json({error:"Solicitação inválida."});
  const accepted=()=>res.status(202).json({accepted:true});
  try{
    const db=getAdminDb(),auth=getAuth();
    let account;
    if(action==="verify"){
      const token=String(req.headers.authorization||"").match(/^Bearer (.+)$/i)?.[1];
      if(!token)return res.status(401).json({error:"Entre novamente na conta."});
      let claims;
      try{claims=await auth.verifyIdToken(token,true);}catch{return res.status(401).json({error:"Entre novamente na conta."});}
      account=await auth.getUser(claims.uid);
      if(account.uid===adminUid||normalize(account.email)!==allow)return res.status(403).json({error:"Envio personalizado restrito ao e-mail de teste autorizado."});
      if(account.emailVerified||account.disabled)return accepted();
    }else{
      const email=normalize(req.body?.email);
      if(email!==allow)return accepted();
      try{account=await auth.getUserByEmail(email);}catch(e){if(e.code==="auth/user-not-found")return accepted();throw e;}
      if(account.uid===adminUid||account.disabled)return accepted();
    }
    const key=crypto.createHash("sha256").update(action+":"+allow).digest("hex");
    const ref=db.collection("itpinkclub_email_preview_limits").doc(key);
    const now=Date.now(),day=new Date(now).toISOString().slice(0,10);
    const permitted=await db.runTransaction(async tx=>{
      const snap=await tx.get(ref),prev=snap.data()||{};
      const count=prev.day===day?Number(prev.count||0):0;
      if(now-Number(prev.last||0)<60000||count>=5)return false;
      tx.set(ref,{day,count:count+1,last:now});return true;
    });
    if(!permitted)return res.status(429).json({error:"Limite de teste atingido. Tente novamente mais tarde."});
    const link=action==="verify"?await auth.generateEmailVerificationLink(account.email):await auth.generatePasswordResetLink(account.email);
    const original=new URL(link);
    const host=process.env.VERCEL_BRANCH_URL||process.env.VERCEL_URL;
    if(!host||!/^[a-z0-9-]+\.vercel\.app$/i.test(host))return res.status(503).json({error:"Endereço de teste indisponível."});
    const localized=new URL("https://"+host+"/auth-action.html");
    const mode=original.searchParams.get("mode"),code=original.searchParams.get("oobCode");
    if(mode!==(action==="verify"?"verifyEmail":"resetPassword")||!code)throw new Error("Invalid action link");
    localized.searchParams.set("mode",mode);localized.searchParams.set("oobCode",code);localized.searchParams.set("lang","pt-BR");
    const message=template(action,account.displayName,localized.toString());
    const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({from:process.env.ITPINK_EMAIL_FROM,to:[account.email],...message}),signal:AbortSignal.timeout(10000)});
    if(!response.ok){console.error("[custom-email] provider status",response.status);return res.status(502).json({error:"Não foi possível enviar o e-mail personalizado. Confira a configuração do serviço."});}
    return accepted();
  }catch(e){console.error("[custom-email] request failed",String(e.code||"unknown"));return res.status(500).json({error:"Não foi possível concluir o envio."});}
};
