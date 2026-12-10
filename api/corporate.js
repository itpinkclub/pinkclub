const {getAdminDb}=require("../lib/shared/firebase-admin");
const {getAuth}=require("firebase-admin/auth");
const crypto=require("node:crypto");
const statuses=["Recebido","Orçamento enviado","Aguardando aprovação da arte","Aguardando entrada","Em produção","Aguardando saldo","Pronto para envio","Finalizado"];
module.exports=async(req,res)=>{
res.setHeader("Cache-Control","no-store");
if(process.env.VERCEL_ENV==="production"||process.env.VERCEL_GIT_COMMIT_REF!=="itpinkclub-homepage-visual-test")return res.status(403).json({error:"Disponível apenas em testes."});
try{
const db=getAdminDb(),col=db.collection("itpinkclub_corporate_preview"),settings=db.collection("itpinkclub_corporate_settings_preview").doc("config");
const config=async()=>({minimum:20,logoFee:null,...(await settings.get()).data()});
if(req.method==="GET"&&!req.headers.authorization)return res.json(await config());
if(req.method==="POST"&&!req.headers.authorization){
const b=req.body||{},c=await config(),q=Number(b.quantity);
const fields=["company","name","email","phone","kit","logo","pack","date","notes","logoLink"];
const data={};for(const k of fields)data[k]=String(b[k]||"").trim().slice(0,2000);
if(!data.company||!data.name||!/^\S+@\S+\.\S+$/.test(data.email)||!data.phone||!Number.isInteger(q)||q<c.minimum||q>100000||!["ready","create","none"].includes(data.logo)||!["Velas","Sabonetes","Kit personalizado"].includes(data.kit)||!["Padrão","Premium"].includes(data.pack)||!/^\d{4}-\d{2}-\d{2}$/.test(data.date)||data.date<new Date().toISOString().slice(0,10))return res.status(400).json({error:"Confira os campos e a quantidade mínima."});
if(data.logo==="ready"&&!/^https:\/\//i.test(data.logoLink))return res.status(400).json({error:"Informe um link HTTPS da logo."});
const key=crypto.createHash("sha256").update(String(req.headers["x-real-ip"]||req.headers["x-forwarded-for"]||"unknown")).digest("hex");
const limit=db.collection("itpinkclub_corporate_limits_preview").doc(key);
const ref=col.doc();await db.runTransaction(async tx=>{const old=(await tx.get(limit)).data()||{},now=Date.now(),count=now-Number(old.start||0)<3600000?Number(old.count||0):0;if(count>=5)throw Error("LIMIT");tx.set(limit,{start:count?old.start:now,count:count+1});tx.set(ref,{...data,quantity:q,status:statuses[0],createdAt:new Date().toISOString()});});return res.status(201).json({id:ref.id});
}
let claims;try{claims=await getAuth().verifyIdToken(String(req.headers.authorization||"").replace(/^Bearer /,""),true);}catch{return res.status(401).json({error:"Sessão inválida."});}
if(claims.uid!=="WMp3gvu3zuegZLDAuqTPLQUDVJ62")return res.status(403).json({error:"Acesso restrito."});
if(req.method==="GET"){const s=await col.orderBy("createdAt","desc").limit(100).get();return res.json({config:await config(),orders:s.docs.map(d=>({id:d.id,...d.data()}))});}
if(req.method==="PATCH"){const b=req.body||{};if(b.config){const minimum=Number(b.config.minimum),logoFee=b.config.logoFee===null?null:Number(b.config.logoFee);if(!Number.isInteger(minimum)||minimum<1||minimum>100000||(logoFee!==null&&(!Number.isFinite(logoFee)||logoFee<0)))return res.status(400).json({error:"Configuração inválida."});await settings.set({minimum,logoFee});}else{if(!/^[a-zA-Z0-9]{20}$/.test(b.id)||!statuses.includes(b.status))return res.status(400).json({error:"Status inválido."});await col.doc(b.id).update({status:b.status});}return res.json({ok:true});}
return res.status(405).end();
}catch(e){return res.status(e.message==="LIMIT"?429:500).json({error:e.message==="LIMIT"?"Limite de solicitações atingido.":"Não foi possível concluir. Tente novamente."});}
};