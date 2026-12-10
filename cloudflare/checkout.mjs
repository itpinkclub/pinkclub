import {quote} from "./shipping.mjs";
import {firebaseToken} from "./firebase.mjs";
const base="https://firestore.googleapis.com/v1/projects/itpinkclub-a786e/databases/(default)/documents";
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const money=v=>Math.round(Number(v)*100)/100;
async function asaas(env,path,body){
 if(!env.ASAAS_API_KEY)fail("Asaas não configurado.",503);
 const r=await fetch("https://api-sandbox.asaas.com/v3"+path,{method:body?"POST":"GET",headers:{access_token:env.ASAAS_API_KEY,Accept:"application/json","Content-Type":"application/json","User-Agent":"ItPinkClub-Test"},...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){const data=await r.json().catch(()=>({}));const stage=path==="/customers"?"cadastro do cliente":path==="/payments"?"criação da cobrança":"consulta do Pix";const detail=(Array.isArray(data.errors)?data.errors:[]).map(e=>String(e.description||"")).map(s=>s.replace(/[^\p{L}\s.,:;!?()-]/gu,"")).join(" ").slice(0,250);const codes=(Array.isArray(data.errors)?data.errors:[]).map(e=>String(e.code||"")).filter(c=>/^[a-zA-Z0-9_-]{1,80}$/.test(c)).slice(0,5).join(", ");fail("Asaas: falha em "+stage+" (HTTP "+r.status+(codes?", "+codes:"")+"). "+detail,502);}
 return r.json();
}
async function store(token,id,data,create=false){
 const fields=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,typeof v==="number"?{doubleValue:v}:{stringValue:String(v)}]));
 const url=base+"/itpinkclub_cloudflare_orders_test/"+id+(create?"?currentDocument.exists=false":"");
 const r=await fetch(url,{method:"PATCH",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({fields})});
 if(!r.ok)fail("Não foi possível registrar o pedido de teste.",create&&[409,412].includes(r.status)?409:502);
}
export async function checkout(env,body){
 const token=await firebaseToken(env);
 if(body.action==="payment_status"){
  const id=String(body.order_id||"");
  if(!/^[a-f0-9-]{36}$/.test(id))fail("Pedido inválido.");
  const r=await fetch(base+"/itpinkclub_cloudflare_orders_test/"+id,{headers:{Authorization:"Bearer "+token}});
  if(!r.ok)fail("Pedido não encontrado.",404);
  const f=(await r.json()).fields||{},p=await asaas(env,"/payments/"+encodeURIComponent(f.payment_id?.stringValue||""));
  if(p.externalReference!==id||money(p.value)!==money(f.amount?.doubleValue))fail("Cobrança incompatível.",409);
  const approved=["CONFIRMED","RECEIVED"].includes(p.status);
  let qr={};if(!approved&&f.method?.stringValue==="PIX"&&p.status==="PENDING")qr=await asaas(env,"/payments/"+encodeURIComponent(p.id)+"/pixQrCode");
  return {status:approved?"approved":String(p.status).toLowerCase(),payment_status:p.status,qr_code:qr.payload||"",qr_code_base64:qr.encodedImage||""};
 }
 if(!["pix_create","card_create"].includes(body.action))fail("Ação inválida.");
 const buyer=body.buyer||{},name=String(buyer.name||"").trim(),email=String(buyer.email||"").trim(),phone=String(buyer.phone||"").replace(/\D/g,"");
 if(name.length<2||name.length>100||email.length>150||!/^\S+@\S+\.\S+$/.test(email)||!/^\d{10,11}$/.test(phone))fail("Confira os dados fictícios do comprador.");
 const s=body.shipping||{},q=await quote(env,body.items,s.cep),rate=q.rates.find(r=>r.id===String(s.id));
 if(!rate||rate.price!==Number(s.price)||q.subtotal!==Number(s.subtotal))fail("Recalcule o frete antes de pagar.",409);
 const fingerprint=JSON.stringify([email.toLowerCase(),phone,body.action,q.cep,rate.id,q.subtotal,rate.price,body.items.map(i=>[String(i.id),Number(i.quantity)]).sort()]);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(fingerprint))),b=>b.toString(16).padStart(2,"0")).join("");
 const id=hash.slice(0,8)+"-"+hash.slice(8,12)+"-"+hash.slice(12,16)+"-"+hash.slice(16,20)+"-"+hash.slice(20,32),amount=money(q.subtotal+rate.price),method=body.action==="pix_create"?"PIX":"CREDIT_CARD";
 try{await store(token,id,{amount,method,status:"creating",environment:"sandbox"},true);}catch(e){if(e.status===409){const existing=await fetch(base+"/itpinkclub_cloudflare_orders_test/"+id,{headers:{Authorization:"Bearer "+token}});if(existing.ok){const f=(await existing.json()).fields||{};if(f.payment_id?.stringValue){const p=await asaas(env,"/payments/"+encodeURIComponent(f.payment_id.stringValue));if(p.externalReference!==id||money(p.value)!==amount)fail("Cobrança incompatível.",409);if(method==="CREDIT_CARD")return {environment:"sandbox",order_id:id,checkout_url:p.invoiceUrl};if(p.status==="PENDING"){const qr=await asaas(env,"/payments/"+encodeURIComponent(p.id)+"/pixQrCode");return {environment:"sandbox",order_id:id,status:p.status,qr_code:qr.payload,qr_code_base64:qr.encodedImage};}}}fail("Tentativa anterior sem confirmação. Confira a cobrança no painel Asaas antes de repetir.",409);}throw e;}
 const customer=await asaas(env,"/customers",{name,email,mobilePhone:phone,externalReference:id});
 const p=await asaas(env,"/payments",{customer:customer.id,billingType:method,value:amount,dueDate:new Date(Date.now()-3*3600000).toISOString().slice(0,10),externalReference:id,description:"It Pink Club - teste"});
 await store(token,id,{amount,method,status:"pending",environment:"sandbox",payment_id:p.id});
 if(method==="CREDIT_CARD")return {environment:"sandbox",order_id:id,checkout_url:p.invoiceUrl};
 const qr=await asaas(env,"/payments/"+encodeURIComponent(p.id)+"/pixQrCode");
 if(!qr.payload||!qr.encodedImage)fail("Asaas não retornou QR Code.",502);
 return {environment:"sandbox",order_id:id,status:p.status,qr_code:qr.payload,qr_code_base64:qr.encodedImage};
}
