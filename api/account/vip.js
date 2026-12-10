const {getAdminDb}=require("../../lib/shared/firebase-admin");
const {getAuth}=require("firebase-admin/auth");
const {createHash}=require("node:crypto");
module.exports=async(req,res)=>{
res.setHeader("Cache-Control","no-store");
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="itpinkclub-homepage-visual-test")return res.status(403).end();
try{
if(req.method==="POST"){
if(!String(req.headers["content-type"]||"").startsWith("application/json"))return res.status(415).end();
const b=req.body||{},name=typeof b.name==="string"?b.name.trim():"",email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
if(!name||name.length>100||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||b.consent!==true)return res.status(400).json({error:"Confira os dados e o consentimento."});
if(b.website)return res.json({ok:true});
const db=getAdminDb(),id=createHash("sha256").update(email).digest("hex"),doc=db.collection("itpinkclub_vip_sandbox").doc(id);
await db.runTransaction(async tx=>{const old=await tx.get(doc);if(!old.exists)tx.create(doc,{name,email,consent:true,consent_version:"vip-v1",created_at:new Date().toISOString(),environment:"sandbox"});});
return res.json({ok:true});
}
if(req.method!=="GET")return res.status(405).end();
const token=String(req.headers.authorization||"").match(/^Bearer (.+)$/i)?.[1];if(!token)return res.status(401).end();
const db=getAdminDb();let claims;try{claims=await getAuth().verifyIdToken(token,true);}catch{return res.status(401).end();}
if(claims.uid!=="WMp3gvu3zuegZLDAuqTPLQUDVJ62")return res.status(403).end();
const snap=await db.collection("itpinkclub_vip_sandbox").orderBy("created_at","desc").limit(100).get();
return res.json({subscribers:snap.docs.map(d=>{const {name,email,created_at}=d.data();return {name,email,created_at};})});
}catch{return res.status(500).json({error:"Não foi possível concluir. Tente novamente."});}
};