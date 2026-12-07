const {getAdminDb}=require("../../lib/shared/firebase-admin");
const {getAuth}=require("firebase-admin/auth");
module.exports=async(req,res)=>{
res.setHeader("Cache-Control","no-store");
if(req.method!=="GET")return res.status(405).end();
if(process.env.VERCEL_ENV!=="preview"||process.env.VERCEL_GIT_COMMIT_REF!=="itpinkclub-homepage-visual-test")return res.status(403).end();
const token=String(req.headers.authorization||"").match(/^Bearer (.+)$/i)?.[1];
if(!token)return res.status(401).end();
try{const db=getAdminDb();let claims;try{claims=await getAuth().verifyIdToken(token,true);}catch{return res.status(401).end();}
if(claims.uid!=="WMp3gvu3zuegZLDAuqTPLQUDVJ62")return res.status(403).end();
const snap=await db.collection("itpinkclub_pedidos_sandbox").orderBy("created_at","desc").limit(50).get();
return res.json({orders:snap.docs.filter(d=>d.data().environment==="sandbox").map(d=>{const o=d.data();return {id:d.id,status:o.status,amount:o.amount,created_at:o.created_at,payment_status:o.payment_status||null};})});
}catch{return res.status(500).json({error:"Não foi possível consultar pedidos."});}
};