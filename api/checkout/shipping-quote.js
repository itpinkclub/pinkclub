const {quote}=require("../../lib/shared/shipping");
module.exports=async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Método não permitido."});}
  try{return res.status(200).json(await quote(req.body?.items,req.body?.cep));}
  catch(e){return res.status(e.status||502).json({error:e.status?e.message:"Não foi possível consultar o frete de teste."});}
};
