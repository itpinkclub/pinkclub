const { getAdminDb } = require("./firebase-admin");
const { getAccessToken } = require("../../lib/melhor-envio/client");
const money = v => Math.round(Number(v)*100)/100;
const shippingSandbox = () => process.env.ITPINK_SANDBOX_CHECKOUT === "enabled" && process.env.VERCEL_ENV !== "production" && (!process.env.VERCEL_GIT_COMMIT_REF || process.env.VERCEL_GIT_COMMIT_REF === "itpinkclub-homepage-visual-test");
const sandbox = () => shippingSandbox() && /^TEST-/.test(process.env.MERCADO_PAGO_ACCESS_TOKEN || "");
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
async function quote(items, postalCode){
  if(!shippingSandbox()) fail("Cotação disponível somente na versão de testes configurada.",503);
  const cep=String(postalCode||"").replace(/\D/g,"");
  if(!/^\d{8}$/.test(cep)) fail("Informe um CEP de 8 dígitos.");
  if(!Array.isArray(items)||!items.length||items.length>20) fail("Carrinho inválido.");
  const db=getAdminDb(), seen=new Set(), products=[];
  let subtotal=0, provisional=false;
  for(const item of items){
    const id=String(item?.id||"").trim(), quantity=Number(item?.quantity);
    if(!id||id.length>150||id.includes("/")||seen.has(id)||!Number.isInteger(quantity)||quantity<1||quantity>20) fail("Produto ou quantidade inválidos.");
    seen.add(id);
    const snap=await db.collection("itpinkclub_catalogo").doc(id).get();
    if(!snap.exists) fail("Produto indisponível.",409);
    const p=snap.data(), price=money(p.preco);
    if(p.ativo===false||!Number.isFinite(price)||price<=0||!(Number(p.estoque)>=quantity)) fail("Produto indisponível ou estoque insuficiente.",409);
    let box=p.embalagemFrete;
    if(!box||!["weight","height","width","length"].every(k=>Number.isFinite(box[k])&&box[k]>0)){
      box={weight:0.5,height:15,width:12,length:12}; provisional=true;
    }
    products.push({id,quantity,weight:box.weight,height:box.height,width:box.width,length:box.length,insurance_value:price});
    subtotal+=price*quantity;
  }
  const token=await getAccessToken();
  const response=await fetch("https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate",{
    method:"POST",headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json","User-Agent":"It Pink Club (itpinkclub@gmail.com)"},
    body:JSON.stringify({from:{postal_code:"06768100"},to:{postal_code:cep},products,options:{receipt:false,own_hand:false}})
  });
  const data=await response.json().catch(()=>null);
  if(!response.ok) fail("Não foi possível consultar o Melhor Envio.",502);
  const raw=Array.isArray(data)?data:Array.isArray(data?.data)?data.data:[];
  const rates=raw.filter(r=>!r.error&&r.id!=null&&(r.custom_price??r.price)!=null&&Number.isFinite(Number(r.custom_price??r.price))&&Number(r.custom_price??r.price)>=0).map(r=>({id:String(r.id),name:String(r.name||"Entrega"),company:String(r.company?.name||""),price:money(r.custom_price??r.price),days:Number(r.custom_delivery_time??r.delivery_time)||null}));
  return {environment:"sandbox",cep,subtotal:money(subtotal),provisional,rates};
}
module.exports={quote,sandbox};
