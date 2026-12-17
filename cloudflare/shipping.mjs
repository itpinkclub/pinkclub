import {firebaseToken} from "./firebase.mjs";
const money=v=>Math.round(Number(v)*100)/100;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
export async function quote(env,items,postalCode,options={}){
 const production=options.production===true;
 const request=options.request||fetch;
 if(production && env.ENABLE_PRODUCTION_SHIPPING!=="yes")fail("Frete de produção desativado.",503);
 const shippingToken=production?env.MELHOR_ENVIO_PRODUCTION_ACCESS_TOKEN:env.MELHOR_ENVIO_SANDBOX_ACCESS_TOKEN;
 const shippingOrigin=production?String(env.PRODUCTION_SHIPPING_ORIGIN_CEP||""):"06768100";
 if(!/^\d{8}$/.test(shippingOrigin))fail("CEP de origem não configurado.",503);
 const cep=String(postalCode||"").replace(/\D/g,"");
 if(!/^\d{8}$/.test(cep)||!Array.isArray(items)||!items.length||items.length>20)fail("Confira o CEP e o carrinho.");
 if(!shippingToken)fail("Frete ainda não configurado.",503);
 const token=production?null:await firebaseToken(env),seen=new Set(),products=[];
 let subtotal=0,provisional=false;
 for(const item of items){
  const id=String(item?.id||""),quantity=Number(item?.quantity);
  if(!id||id.length>150||id.includes("/")||id==="."||id===".."||seen.has(id)||!Number.isInteger(quantity)||quantity<1||quantity>20)fail("Produto ou quantidade inválidos.");
  seen.add(id);
  const r=await request("https://firestore.googleapis.com/v1/projects/itpinkclub-a786e/databases/(default)/documents/itpinkclub_catalogo/"+encodeURIComponent(id),token?{headers:{Authorization:"Bearer "+token}}:{});
  if(!r.ok)fail("Não foi possível consultar o produto.",r.status===404?409:502);
  const f=(await r.json()).fields||{};
  const num=v=>Number(v?.integerValue??v?.doubleValue??v?.stringValue);
  const price=money(num(f.preco));
  if(f.ativo?.booleanValue===false||!Number.isFinite(price)||price<=0||!(num(f.estoque)>=quantity))fail("Produto indisponível ou estoque insuficiente.",409);
  const b=f.embalagemFrete?.mapValue?.fields||{};
  let box=Object.fromEntries(["weight","height","width","length"].map(k=>[k,num(b[k])]));
  if(!Object.values(box).every(v=>Number.isFinite(v)&&v>0)){if(production)fail("Produto sem embalagem validada para envio.",409);box={weight:0.5,height:15,width:12,length:12};provisional=true;}
  products.push({id,quantity,...box,insurance_value:price});subtotal+=price*quantity;
 }
 const r=await request((production?"https://www.melhorenvio.com.br":"https://sandbox.melhorenvio.com.br")+"/api/v2/me/shipment/calculate",{method:"POST",headers:{Authorization:"Bearer "+shippingToken,Accept:"application/json","Content-Type":"application/json","User-Agent":"It Pink Club (itpinkclub@gmail.com)"},body:JSON.stringify({from:{postal_code:shippingOrigin},to:{postal_code:cep},products,options:{receipt:false,own_hand:false}})});
 if(!r.ok){const reason=({401:"token inválido ou expirado",403:"token sem permissão para cotação",422:"dados da cotação rejeitados",429:"limite de consultas atingido"})[r.status]||"falha no serviço";fail("Melhor Envio "+(production?"Produção":"Sandbox")+": "+reason+" (HTTP "+r.status+").",502);}
 const data=await r.json(),raw=Array.isArray(data)?data:Array.isArray(data?.data)?data.data:[];
 const rates=raw.filter(r=>!r.error&&r.id!=null&&(r.custom_price??r.price)!=null&&Number.isFinite(Number(r.custom_price??r.price))&&Number(r.custom_price??r.price)>=0).map(r=>({id:String(r.id),name:String(r.name||"Entrega"),company:String(r.company?.name||""),price:money(r.custom_price??r.price),days:Number(r.custom_delivery_time??r.delivery_time)||null}));
 return {environment:production?"production":"sandbox",cep,subtotal:money(subtotal),provisional,rates};
}

