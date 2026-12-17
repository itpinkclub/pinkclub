import {db} from "./firebase.js";
import {collection,getDocs} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const $=id=>document.getElementById(id),money=n=>((n||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const labels={simulated_pending:"Aguardando simulação",simulated_paid:"Pago (simulado)",simulated_expired:"Expirado",received:"Recebido",production:"Em produção",packed:"Embalado",shipped:"Enviado",delivered:"Entregue",pending:"Aguardando",expired:"Expirado"};
const next={received:"production",production:"packed",packed:"shipped",shipped:"delivered"};
function el(tag,value){const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;}
function cell(row,value){const td=el("td");td.append(value instanceof Node?value:document.createTextNode(String(value??"—")));row.append(td);}
async function api(body){const r=await fetch("/api/test/fulfillment",body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});const d=await r.json();if(!r.ok)throw Error(d.error||"Falha no painel");return d;}
async function action(button,body){button.disabled=true;try{await api(body);await render();$("message").textContent="Alteração de teste salva.";}catch(e){$("message").textContent=e.message;}finally{button.disabled=false;}}
async function render(){
 $("message").textContent="Carregando...";
 const [catalog,data]=await Promise.all([getDocs(collection(db,"itpinkclub_catalogo")),api()]);
 const policies=new Map(data.products.map(p=>[p.id,p])),products=$("products"),orders=$("orders");products.replaceChildren();orders.replaceChildren();
 const names=new Map(catalog.docs.map(p=>[p.id,p.data().nome||p.id]));
 for(const doc of catalog.docs){const p=doc.data(),policy=policies.get(doc.id);if(p.ativo===false)continue;
 const row=el("tr"),mode=el("select");for(const [value,label] of [["ready","Pronta entrega"],["made_to_order","Sob encomenda"]])mode.add(new Option(label,value));mode.value=policy?.mode||"ready";
 const stock=el("input"),lead=el("input");for(const i of [stock,lead]){i.type="number";i.min="0";i.step="1";}stock.value=policy?.stock??Math.max(0,Number(p.estoque)||0);lead.value=policy?.leadDays??0;
 const button=el("button",policy?"Salvar":"Configurar");button.onclick=()=>action(button,{action:"configure",id:doc.id,mode:mode.value,stock:Number(stock.value),leadDays:Number(lead.value)});
 for(const v of [p.nome||doc.id,mode,stock,policy?.reserved??0,lead,button])cell(row,v);products.append(row);}
 for(const o of [...data.orders].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0))){const row=el("tr"),items=Array.isArray(o.items)?o.items.map(i=>(names.get(i.id)||i.id)+" × "+i.quantity).join(", "):"Simulação anterior (sem reserva)";
 const button=el("button",next[o.fulfillment]?labels[next[o.fulfillment]]:"—");button.disabled=!(o.status==="simulated_paid"&&next[o.fulfillment]);button.onclick=()=>action(button,{action:"advance",id:o.id,next:next[o.fulfillment]});
 for(const v of [o.id.slice(0,10),money(o.amountCents),labels[o.status]||o.status,labels[o.fulfillment]||"Anterior",items,button])cell(row,v);orders.append(row);}
 if(!data.orders.length){const row=el("tr"),td=el("td","Nenhum pedido de teste.");td.colSpan=6;row.append(td);orders.append(row);}
 const summary=$("summary");summary.replaceChildren();for(const [label,value] of [["Produtos configurados",data.products.length],["Reservas",data.products.reduce((a,p)=>a+p.reserved,0)],["Pedidos pagos (simulação)",data.orders.filter(o=>o.status==="simulated_paid").length]]){const card=el("div");card.append(el("strong",value),el("span",label));summary.append(card);}
 $("message").textContent="";
}
$("refresh").onclick=()=>render().catch(e=>$("message").textContent=e.message);render().catch(e=>$("message").textContent=e.message);
