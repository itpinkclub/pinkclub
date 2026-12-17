import {fulfillmentStore,availability} from "./fulfillment-test.mjs";
const money=v=>Math.round(Number(v)*100)/100;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
export async function quote(env,items,postalCode,request=fetch){
 const cep=String(postalCode||"").replace(/\D/g,"");
 if(!/^\d{8}$/.test(cep)||!Array.isArray(items)||!items.length||items.length>20)fail("Confira o CEP e o carrinho.");
 if(!env.MELHOR_ENVIO_SANDBOX_ACCESS_TOKEN)fail("Frete de teste ainda não configurado.",503);
 const seen=new Set(),products=[];
 let subtotal=0,provisional=false,leadDays=0;
 const store=env.ENABLE_TEST_FULFILLMENT==="yes"?await fulfillmentStore(env):null;
 for(const item of items){
  const id=String(item?.id||""),quantity=Number(item?.quantity);
  if(!id||id.length>150||id.includes("/")||id==="."||id===".."||seen.has(id)||!Number.isInteger(quantity)||quantity<1||quantity>20)fail("Produto ou quantidade inválidos.");
  seen.add(id);
  const r=await request("https://firestore.googleapis.com/v1/projects/itpinkclub-a786e/databases/(default)/documents/itpinkclub_catalogo/"+encodeURIComponent(id));
  if(!r.ok)fail("Não foi possível consultar o produto.",r.status===404?409:502);
  const f=(await r.json()).fields||{};
  const num=v=>Number(v?.integerValue??v?.doubleValue??v?.stringValue);
  const price=money(num(f.preco));
  const policy=store?await store.product(id):null;
  if(store&&!policy)fail("Configure este produto no painel de testes.",409);
  if(policy)leadDays=Math.max(leadDays,policy.leadDays);
  if(f.ativo?.booleanValue===false||!Number.isFinite(price)||price<=0||!((policy?availability(policy):num(f.estoque))>=quantity))fail("Produto indisponível ou estoque insuficiente.",409);
  const b=f.embalagemFrete?.mapValue?.fields||{};
  let box=Object.fromEntries(["weight","height","width","length"].map(k=>[k,num(b[k])]));
  if(!Object.values(box).every(v=>Number.isFinite(v)&&v>0)){box={weight:0.5,height:15,width:12,length:12};provisional=true;}
  products.push({id,quantity,...box,insurance_value:price});subtotal+=price*quantity;
 }
 const r=await request("https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate",{method:"POST",headers:{Authorization:"Bearer "+env.MELHOR_ENVIO_SANDBOX_ACCESS_TOKEN,Accept:"application/json","Content-Type":"application/json","User-Agent":"It Pink Club (itpinkclub@gmail.com)"},body:JSON.stringify({from:{postal_code:"06768100"},to:{postal_code:cep},products,options:{receipt:false,own_hand:false}})});
 if(!r.ok){const reason=({401:"token inválido ou expirado",403:"token sem permissão para cotação",422:"dados da cotação rejeitados",429:"limite de consultas atingido"})[r.status]||"falha no serviço";fail("Melhor Envio Sandbox: "+reason+" (HTTP "+r.status+").",502);}
 const data=await r.json(),raw=Array.isArray(data)?data:Array.isArray(data?.data)?data.data:[];
 const rates=raw.filter(r=>!r.error&&r.id!=null&&(r.custom_price??r.price)!=null&&Number.isFinite(Number(r.custom_price??r.price))&&Number(r.custom_price??r.price)>=0).map(r=>({id:String(r.id),name:String(r.name||"Entrega"),company:String(r.company?.name||""),price:money(r.custom_price??r.price),days:Number(r.custom_delivery_time??r.delivery_time)||null}));
 return {environment:"sandbox",cep,subtotal:money(subtotal),provisional,leadDays,rates};
}
