import {firebaseToken,testProject} from "./firebase.mjs";
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
const orderCollection="itpinkclub_infinitepay_orders_test", productCollection="itpinkclub_fulfillment_test";
const itemId=id=>typeof id==="string"&&id.length>0&&id.length<=150&&!/[\/]/.test(id)&&![".",".."].includes(id);
const orderId=id=>typeof id==="string"&&/^[a-f0-9]{64}$/.test(id);
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
export function validatePolicy(b){
 if(!itemId(b.id)||!["ready","made_to_order"].includes(b.mode)||!integer(b.stock,0,100000)||!integer(b.leadDays,0,90)||(b.mode==="made_to_order"&&b.leadDays<1))fail("Confira modalidade, estoque e prazo.",400);
 return {mode:b.mode,stock:b.stock,leadDays:b.mode==="ready"?0:b.leadDays};
}
export function availability(policy){return policy.mode==="made_to_order"?20:policy.stock-policy.reserved;}
export function planReservation(items,policies){
 if(!Array.isArray(items)||!items.length||items.length>20)fail("Carrinho inválido.",400);
 const seen=new Set();return items.map(i=>{
  if(!itemId(i.id)||!integer(i.quantity,1,20)||seen.has(i.id))fail("Produto inválido.",400);
  seen.add(i.id);const p=policies.get(i.id);
  if(!p||!integer(p.stock,0,100000)||!integer(p.reserved,0,p.stock)||!["ready","made_to_order"].includes(p.mode))fail("Configure o produto no painel de testes.");
  if(availability(p)<i.quantity)fail("Estoque de teste insuficiente.");
  return {id:i.id,quantity:i.quantity,mode:p.mode,leadDays:p.leadDays};
 });
}
export function settlement(order,policies,action,now=Date.now()){
 if(order.status!=="simulated_pending")return null;
 const expired=now>=order.expiresAt;
 if(action==="expire"&&!expired)return null;
 const status=expired?"simulated_expired":"simulated_paid";
 const changes=[];
 for(const i of order.items){
  if(i.mode!=="ready")continue;
  const p=policies.get(i.id);
  if(!p||p.reserved<i.quantity||p.stock<i.quantity)fail("Reserva inconsistente. Confira no painel.");
  changes.push({id:i.id,value:{...p,reserved:p.reserved-i.quantity,stock:p.stock-(status==="simulated_paid"?i.quantity:0)}});
 }
 return {status,changes};
}
const encode=o=>Object.fromEntries(Object.entries(o).filter(([k,v])=>k!=="version"&&k!=="id"&&v!==undefined).map(([k,v])=>[k,typeof v==="number"?{integerValue:String(v)}:{stringValue:typeof v==="string"?v:JSON.stringify(v)}]));
function decode(d){const o=Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,v.integerValue!==undefined?Number(v.integerValue):v.stringValue]));if(typeof o.items==="string")o.items=JSON.parse(o.items);return {...o,id:d.name.split("/").pop(),version:d.updateTime};}
export async function fulfillmentStore(env,request=fetch,getToken=firebaseToken){
 const root="projects/"+testProject(env)+"/databases/(default)/documents";
 const base="https://firestore.googleapis.com/v1/"+root;
 const token=await getToken(env);const headers={Authorization:"Bearer "+token,"Content-Type":"application/json"};
 async function get(c,id){const r=await request(base+"/"+c+"/"+encodeURIComponent(id),{headers});if(r.status===404)return null;if(!r.ok)fail("Não foi possível consultar dados de testes.",502);return decode(await r.json());}
 async function list(c){let pageToken="",result=[];do{const r=await request(base+"/"+c+"?pageSize=100"+(pageToken?"&pageToken="+encodeURIComponent(pageToken):""),{headers});if(!r.ok)fail("Falha ao listar dados de testes.",502);const p=await r.json();result.push(...(p.documents||[]).map(decode));pageToken=p.nextPageToken||"";if(result.length>1000)fail("Limite de registros de testes atingido.");}while(pageToken);return result;}
 function write(c,id,value,previous){return {update:{name:root+"/"+c+"/"+id,fields:encode(value)},currentDocument:previous?{updateTime:previous.version}:{exists:false}};}
 async function commit(writes){const r=await request(base+":commit",{method:"POST",headers,body:JSON.stringify({writes})});if(r.ok)return true;const d=await r.json().catch(()=>({}));if([409,412].includes(r.status)||["ABORTED","FAILED_PRECONDITION","ALREADY_EXISTS"].includes(d.error?.status))return false;fail("Falha ao registrar alterações de testes.",502);}
 const product=id=>get(productCollection,id);
 const getOrder=id=>get(orderCollection,id);
 const policies=async items=>new Map(await Promise.all(items.map(async i=>[i.id,await product(i.id)])));
 async function settle(id,action){
  const o=await getOrder(id);if(!o||!Array.isArray(o.items))return false;
  const p=await policies(o.items);const s=settlement(o,p,action);
  if(!s)return true;
  return commit([write(orderCollection,id,{...o,status:s.status,fulfillment:s.status==="simulated_paid"?"received":"expired"},o),...s.changes.map(i=>write(productCollection,i.id,i.value,p.get(i.id)))]);
 }
 return {
  product,products:()=>list(productCollection),get:getOrder,
  async configure(b){const v=validatePolicy(b),old=await product(b.id);if(old?.reserved&&(v.mode!==old.mode||v.stock<old.reserved))fail("Há reservas ativas. Não altere a modalidade nem reduza o estoque abaixo da reserva.");if(!await commit([write(productCollection,b.id,{...v,reserved:old?.reserved||0},old)]))fail("Produto alterado. Atualize e tente novamente.");},
  async create(id,amountCents,metadata){
   if(!orderId(id))fail("Pedido inválido.",400);if(await getOrder(id))return false;
   const p=await policies(metadata.items),items=planReservation(metadata.items,p);
   const order={status:"simulated_pending",amountCents,environment:"simulation",fulfillment:"pending",expiresAt:Date.now()+30*60*1000,createdAt:Date.now(),items,shippingCents:metadata.shippingCents,leadDays:Math.max(...items.map(i=>i.leadDays)),shippingDays:metadata.shippingDays||0};
   return commit([write(orderCollection,id,order,null),...items.filter(i=>i.mode==="ready").map(i=>write(productCollection,i.id,{...p.get(i.id),reserved:p.get(i.id).reserved+i.quantity},p.get(i.id)))]);
  },
  async complete(o){return settle(o.id,"pay");},
  async expire(o){return settle(o.id,"expire");},
  async orders(){const orders=await list(orderCollection);for(const o of orders)if(o.status==="simulated_pending"&&Array.isArray(o.items)&&o.expiresAt<=Date.now())await settle(o.id,"expire");return list(orderCollection);},
  async advance(id,next){if(!orderId(id))fail("Pedido inválido.",400);const o=await getOrder(id);const transitions={received:"production",production:"packed",packed:"shipped",shipped:"delivered"};if(!o||o.status!=="simulated_paid"||!Array.isArray(o.items)||transitions[o.fulfillment]!==next)fail("Etapa incompatível.");if(!await commit([write(orderCollection,id,{...o,fulfillment:next},o)]))fail("Pedido alterado. Atualize.");}
 };
}
