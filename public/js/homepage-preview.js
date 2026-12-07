import { db } from "./firebase.js";
import { collection, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

let produtos = [];
const IMAGENS_LOCAIS = Object.freeze({
  "Honey Dreams": "/images/honey%202.png",
  "Berry Love": "/assets/products/berry-love.webp",
  "Vanilla Comfort": "/assets/products/vanilla-comfort.webp",
  "Lavender Calm": "/assets/products/lavender-calm.webp",
  "Cinnamon Soul": "/assets/products/cinnamon-soul.webp"
});
let carrinho = JSON.parse(localStorage.getItem("itpinkclub-carrinho") || "[]");
const carrinhoDialog = document.querySelector("#carrinho-dialog");
const carrinhoItens = document.querySelector("#carrinho-itens");
const carrinhoContagem = document.querySelector("#carrinho-contagem");
const carrinhoSubtotal = document.querySelector("#carrinho-subtotal");
const checkoutDialog = document.querySelector("#checkout-dialog");
const checkoutForm = document.querySelector("#checkout-form");
const checkoutMessage = document.querySelector("#checkout-message");
const checkoutSubmit = document.querySelector("#checkout-submit");
const pixPaymentPanel = document.querySelector("#checkout-pix-payment");
const pixPaymentStatus = document.querySelector("#checkout-pix-status");
const pixPaymentImage = document.querySelector("#checkout-pix-image");
const pixPaymentCode = document.querySelector("#checkout-pix-code");
const pixPaymentCopy = document.querySelector("#checkout-pix-copy");
const pixPaymentRetry = document.querySelector("#checkout-pix-retry");
let pixOrderId = "";
let pixPollTimer = null;
let pixQrAttempts = 0;
const formatarDinheiro = (valor) => Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const CATEGORIAS = Object.freeze({
  "velas": "Velas aromáticas",
  "sabonetes": "Sabonetes artesanais",
  "sais-banho": "Sais de banho",
  "kits-casamento": "Kits de casamento",
  "kits-aniversario": "Kits de aniversário",
  "kits-corporativos": "Kits corporativos"
});

const container = document.querySelector("#produtos");
const resultado = document.querySelector("#resultado");
const vitrine = document.querySelector(".vitrine");
const busca = document.querySelector("#pesquisa");
const botoesCategoria = [...document.querySelectorAll("[data-categoria]")];
let categoriaAtiva = "todos";

const detailParams=new URLSearchParams(location.search);
const categoryKey=detailParams.get("categoria");
const categoryMode=detailParams.has("categoria");
const detailMode=detailParams.has("produto")||detailParams.has("previa")||categoryMode;
const detailPage=document.querySelector("#ipc-product-page");
const aromas=Object.freeze({"Honey Dreams":"Mel","Berry Love":"Frutas vermelhas","Vanilla Comfort":"Baunilha","Lavender Calm":"Lavanda","Cinnamon Soul":"Canela"});
const slug=name=>String(name).trim().toLowerCase().replace(/\s+/g,"-");
const homeHref=hash=>location.pathname+(hash||"");
function productHref(p){
  const params=new URLSearchParams(p.id&&!p.demonstracao?{produto:p.id}:{previa:slug(p.nome)});
  return location.pathname+"?"+params.toString();
}
if(detailMode){
  detailPage.hidden=false;
  document.querySelectorAll(".site-header a[href^='#'],.site-footer a[href^='#']").forEach(a=>{
    if(a.getAttribute("href")!=="#contato")a.href=homeHref(a.getAttribute("href"));
  });
}
function productPhoto(p){
  const img=document.createElement("img");
  img.alt=p.nome+" — It Pink Club";
  const fallback=p.imagem||"";
  img.src=fallback||"/images/"+slug(p.nome)+"-bege.webp";
  img.onerror=()=>{
    if(fallback&&img.getAttribute("src")!==fallback){img.src=fallback;return;}
    const empty=document.createElement("div");empty.className="ipc-detail-no-photo";empty.textContent="Foto em breve";img.replaceWith(empty);
  };
  return img;
}
function el(tag,cls,txt){
  const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;
}

const categoryLabels={...CATEGORIAS,kits:"Kits presenteáveis",favoritos:"Meus favoritos"};
const matchesCategory=(p,key)=>key==="favoritos"?favoriteIds.has(p.id):key==="kits"?["kits-casamento","kits-aniversario"].includes(p.categoria):p.categoria===key;

function readIdSet(key){try{const v=JSON.parse(localStorage.getItem(key)||"[]");return new Set(Array.isArray(v)?v.filter(x=>typeof x==="string"):[]);}catch{return new Set();}}
const favoriteIds=readIdSet("itpinkclub-favorites");
const watchIds=readIdSet("itpinkclub-restock-watch");
function persistIds(key,set){try{localStorage.setItem(key,JSON.stringify([...set]));}catch{}}
function refreshFavoriteButtons(){
  const count=document.querySelector("#ipc-favorite-count");if(count)count.textContent=String(favoriteIds.size);
  document.querySelectorAll("[data-ipc-favorite]").forEach(btn=>{const saved=favoriteIds.has(btn.dataset.ipcFavorite);btn.textContent=saved?"♥ Salvo":"♡ Favoritar";btn.setAttribute("aria-pressed",String(saved));});
}
function favoriteButton(p,after){
  const btn=el("button","ipc-favorite-button");btn.type="button";btn.dataset.ipcFavorite=p.id;
  function paint(){const saved=favoriteIds.has(p.id);btn.textContent=saved?"♥ Salvo":"♡ Favoritar";btn.setAttribute("aria-pressed",String(saved));}
  btn.addEventListener("click",()=>{if(favoriteIds.has(p.id))favoriteIds.delete(p.id);else favoriteIds.add(p.id);persistIds("itpinkclub-favorites",favoriteIds);paint();refreshFavoriteButtons();if(after)after();});
  paint();return btn;
}
function watchButton(p){
  const box=el("div","ipc-watch-box");const btn=el("button","ipc-favorite-button");btn.type="button";
  const message=el("p","ipc-detail-delivery","O acompanhamento funciona neste navegador ao visitar a loja. Não envia e-mail nem WhatsApp.");
  function paint(){const saved=watchIds.has(p.id);btn.textContent=saved?"✓ Acompanhando disponibilidade":"Avise-me quando voltar (neste navegador)";btn.setAttribute("aria-pressed",String(saved));}
  btn.addEventListener("click",()=>{if(watchIds.has(p.id))watchIds.delete(p.id);else watchIds.add(p.id);persistIds("itpinkclub-restock-watch",watchIds);paint();});paint();box.append(btn,message);return box;
}
function showRestockNotices(){
  refreshFavoriteButtons();
  const ready=produtos.filter(p=>p.ativo!==false&&p.preco>0&&p.estoque>0&&watchIds.has(p.id));
  if(!ready.length)return;
  const existing=document.querySelector("#ipc-restock-notice");if(existing)existing.remove();
  const banner=el("aside","ipc-restock-notice");banner.id="ipc-restock-notice";banner.setAttribute("role","status");
  banner.append(el("strong","","Seus favoritos voltaram ao estoque: "));
  for(const p of ready){const link=el("a","",p.nome);link.href=productHref(p);banner.append(link);}
  const close=el("button","","Dispensar");close.type="button";close.addEventListener("click",()=>{ready.forEach(p=>watchIds.delete(p.id));persistIds("itpinkclub-restock-watch",watchIds);banner.remove();});banner.append(close);
  document.querySelector(".site-header").after(banner);
}
function productShipping(p,qty){
  const panel=el("details","ipc-detail-care ipc-product-shipping");panel.open=true;
  panel.append(el("summary","","Calcular frete e prazo (teste)"));
  const controls=el("div","ipc-product-shipping-controls");
  const cep=el("input","");cep.type="text";cep.inputMode="numeric";cep.maxLength=9;cep.placeholder="00000-000";cep.setAttribute("aria-label","CEP de entrega");
  const btn=el("button","","Calcular");btn.type="button";
  const result=el("div","ipc-product-shipping-result");result.setAttribute("role","status");
  let version=0;
  const reset=()=>{version++;result.textContent="";};
  cep.addEventListener("input",reset);qty.addEventListener("input",reset);
  btn.addEventListener("click",async()=>{
    const postal=cep.value.replace(/\D/g,""),quantity=Number(qty.value);
    if(!/^\d{8}$/.test(postal)){result.textContent="Informe um CEP válido.";return;}
    if(!Number.isInteger(quantity)||quantity<1||quantity>Math.min(20,p.estoque)){result.textContent="Confira a quantidade (máximo de 20 por produto).";return;}
    const current=++version;btn.disabled=true;result.textContent="Consultando o Melhor Envio...";
    try{
      const response=await fetch("/api/checkout/shipping-quote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cep:postal,items:[{id:p.id,quantity}]})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!Array.isArray(data.rates))throw new Error(data.error||"Cotação disponível na versão de testes da Vercel.");
      if(current!==version)return;
      result.replaceChildren();
      if(!data.rates.length){result.textContent="Nenhuma opção de entrega disponível.";return;}
      for(const rate of data.rates){const row=el("p","");row.textContent=[rate.company,rate.name,formatarDinheiro(rate.price),rate.days?rate.days+" dias úteis":""].filter(Boolean).join(" — ");result.append(row);}
      result.append(el("small","",data.provisional?"Simulação com medidas provisórias.":"Cotação de teste para este produto."));
    }catch(e){if(current===version)result.textContent=e.message||"Não foi possível calcular o frete.";}finally{btn.disabled=false;}
  });
  controls.append(cep,btn);panel.append(controls,result);return panel;
}
refreshFavoriteButtons();

function renderCategory(){
  const title=categoryLabels[categoryKey];
  if(!title){detailPage.append(el("h1","","Categoria não encontrada"));return;}
  document.title=title+" | It Pink Club";
  document.querySelectorAll(".primary-nav a").forEach(a=>{
    const active=new URL(a.href,location.href).searchParams.get("categoria")===categoryKey;
    a.classList.toggle("nav-current",active);if(active)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
  });
  const back=detailPage.querySelector(".ipc-detail-back");if(back){back.textContent="← Voltar ao início";back.href=homeHref("#inicio");}
  const head=el("div","ipc-category-heading");head.append(el("p","ipc-detail-kicker","COLEÇÃO IT PINK CLUB"),el("h1","",title));
  const all=produtos.filter(p=>p.ativo!==false&&(categoryKey==="favoritos"||matchesCategory(p,categoryKey))&&p.preco>0);
  const tools=el("div","ipc-category-tools");
  const search=el("input","");search.type="search";search.placeholder="Buscar nesta categoria";search.setAttribute("aria-label","Buscar nesta categoria");
  const sort=el("select","");sort.setAttribute("aria-label","Ordenar produtos");
  for(const [v,t] of [["featured","Destaques"],["low","Menor preço"],["high","Maior preço"],["name","Nome A–Z"]])sort.add(new Option(t,v));
  tools.append(search,sort);
  const count=el("p","ipc-category-count");count.setAttribute("aria-live","polite");
  const grid=el("div","ipc-category-grid");
  function update(){
    const term=search.value.trim().toLocaleLowerCase("pt-BR");
    const list=all.filter(p=>matchesCategory(p,categoryKey)).filter(p=>(p.nome+" "+p.descricao+" "+(p.atributos?.aroma||"")).toLocaleLowerCase("pt-BR").includes(term));
    list.sort((a,b)=>sort.value==="low"?a.preco-b.preco:sort.value==="high"?b.preco-a.preco:sort.value==="name"?a.nome.localeCompare(b.nome,"pt-BR"):Number(b.destaque)-Number(a.destaque));
    count.textContent=list.length+" "+(list.length===1?"produto":"produtos");
    grid.replaceChildren();
    if(!list.length){grid.append(el("p","ipc-category-empty",term?"Nenhum produto corresponde à busca.":categoryKey==="favoritos"?"Salve seus produtos preferidos para encontrá-los aqui.":"Em breve, novos produtos nesta categoria."));return;}
    for(const p of list){
      const card=el("article","ipc-category-product");
      const link=el("a","ipc-category-photo");link.href=productHref(p);link.append(productPhoto(p));
      const name=el("a","ipc-category-name",p.nome);name.href=productHref(p);
      const price=el("strong","",formatarDinheiro(p.preco));
      const status=el("p","ipc-detail-stock",p.estoque>0?"Disponível":"Esgotado");
      const btn=el("a","ipc-category-view","Ver produto");btn.href=productHref(p);
      card.append(link,name,price,status,btn,favoriteButton(p,categoryKey==="favoritos"?update:null));grid.append(card);
    }
  }
  search.addEventListener("input",update);sort.addEventListener("change",update);
  detailPage.append(head,tools,count,grid);update();
}
function productGallery(p){
  const wrapper=el("div","ipc-product-gallery");
  const main=el("button","ipc-detail-photo ipc-zoom-trigger");main.type="button";main.setAttribute("aria-label","Ampliar foto do produto");
  const initial=productPhoto(p);
  const registered=[...new Set([p.imagem,...(p.fotos||[])].filter(Boolean))];
  const slides=[initial,...registered.filter(src=>src!==initial.getAttribute("src")&&src!==p.imagem).map(src=>{const img=el("img","");img.src=src;img.alt=p.nome+" — foto adicional";return img;})];
  // The first slide keeps the storefront's primary image/fallback.
  let active=0;const thumbs=el("div","ipc-gallery-thumbs");
  const zoom=el("dialog","ipc-photo-dialog");zoom.setAttribute("aria-label","Foto ampliada de "+p.nome);
  const close=el("button","ipc-photo-close","×");close.type="button";close.setAttribute("aria-label","Fechar foto ampliada");
  const large=el("img","");large.alt=p.nome+" — foto ampliada";
  close.addEventListener("click",()=>zoom.close());zoom.addEventListener("click",e=>{if(e.target===zoom)zoom.close();});
  zoom.append(close,large);
  const controls=[];
  function select(index){active=index;main.replaceChildren(slides[index]);controls.forEach((b,i)=>b.setAttribute("aria-pressed",String(i===index)));}
  for(let i=0;i<slides.length;i++){const button=el("button","ipc-gallery-thumb");button.type="button";button.setAttribute("aria-label","Mostrar foto "+(i+1));const img=slides[i].cloneNode(false);img.alt="";if(i===0&&p.imagem)img.src=p.imagem;button.append(img);button.addEventListener("click",()=>select(i));controls.push(button);thumbs.append(button);}
  main.addEventListener("click",()=>{const src=slides[active].currentSrc||slides[active].src;if(!src)return;large.src=src;zoom.showModal();});
  select(0);wrapper.append(main);
  if(slides.length>1)wrapper.append(thumbs);
  wrapper.append(el("p","ipc-gallery-hint","Clique na foto para ampliar"),zoom);
  return wrapper;
}

function renderDetail(error=false){
  if(!detailMode)return;
  detailPage.replaceChildren();
  detailPage.setAttribute("aria-busy","false");
  const back=el("a","ipc-detail-back","← Voltar à coleção");back.href=homeHref("#colecao");
  detailPage.append(back);
  if(error){detailPage.append(el("p","ipc-detail-notice","Não foi possível consultar o catálogo. Atualize a página para tentar novamente."));return;}
  if(categoryMode){renderCategory();return;}
  const id=detailParams.get("produto"), preview=detailParams.get("previa");
  const previewName=Object.keys(aromas).find(name=>slug(name)===preview);
  let p=id?produtos.find(x=>x.id===id&&x.ativo!==false):produtos.find(x=>x.ativo!==false&&previewName&&slug(x.nome)===preview);
  if(!p&&previewName&&!id)p={nome:previewName,tituloCategoria:"Velas aromáticas",categoria:"velas",imagem:IMAGENS_LOCAIS[previewName],descricao:"",preco:0,estoque:0,demonstracao:true};
  if(!p){detailPage.append(el("h1","","Produto não encontrado"),el("p","ipc-detail-notice","Este produto não está disponível no catálogo."));return;}
  document.title=p.nome+" | It Pink Club";
  back.href=location.pathname+"?categoria="+encodeURIComponent(p.categoria);back.textContent="← Voltar à categoria";
  const layout=el("div","ipc-detail-layout");
  const photo=productGallery(p);
  const info=el("div","ipc-detail-info");
  const eyebrow=el("p","ipc-detail-kicker",p.tituloCategoria+" • IT PINK CLUB");
  const title=el("h1","",p.nome);
  const aroma=p.atributos?.aroma||aromas[p.nome];
  const price=el("p","ipc-detail-price",p.preco>0?formatarDinheiro(p.preco):"Preço a confirmar");
  const availability=el("p","ipc-detail-stock",p.preco>0&&p.estoque>0?"Disponível":p.demonstracao||!p.preco?"Em breve":"Esgotado");
  const desc=el("p","ipc-detail-description",p.descricao||"A descrição completa será disponibilizada em breve.");
  info.append(eyebrow,title);
  if(aroma)info.append(el("p","ipc-detail-aroma","Fragrância: "+aroma));
  info.append(price,availability,desc);
  const specs=el("dl","ipc-detail-specs");for(const [key,label] of Object.entries({peso:"Conteúdo",composicao:"Composição",tempoQueima:"Tempo de queima",tamanho:"Tamanho",embalagem:"Recipiente",tipo:"Ocasião",itens:"Itens inclusos",personalizacao:"Personalização",quantidadeMinima:"Quantidade mínima"})){const val=p.atributos?.[key];if(val){specs.append(el("dt","",label),el("dd","",String(val)));}}if(specs.children.length)info.append(specs);
  const purchase=el("div","ipc-detail-purchase");
  const qtyLabel=el("label","ipc-detail-qty","Quantidade");
  const qty=document.createElement("input");qty.type="number";qty.min="1";qty.max=String(Math.max(1,Math.floor(p.estoque||0)));qty.step="1";qty.value="1";qtyLabel.append(qty);
  const available=Boolean(p.id&&p.preco>0&&p.estoque>0&&!p.demonstracao);
  qty.disabled=!available;
  const add=el("button","cart-add ipc-detail-add",available?"Adicionar ao carrinho":availability.textContent);add.type="button";add.disabled=!available;
  const feedback=el("p","ipc-detail-feedback");feedback.setAttribute("role","status");
  add.addEventListener("click",()=>{
    const n=Number(qty.value), current=carrinho.find(x=>x.id===p.id), fresh=produtos.find(x=>x.id===p.id&&x.ativo!==false);
    if(!fresh||!Number.isInteger(n)||n<1||n+(current?.quantidade||0)>fresh.estoque){feedback.textContent="Quantidade acima do estoque disponível.";return;}
    if(current){current.quantidade+=n;current.preco=fresh.preco;}
    else carrinho.push({id:fresh.id,nome:fresh.nome,preco:fresh.preco,imagem:fresh.imagem,quantidade:n});
    salvarCarrinho();feedback.textContent="Produto adicionado ao carrinho.";carrinhoDialog.showModal();
  });
  purchase.append(qtyLabel,add);info.append(purchase,feedback);
  const actions=el("div","ipc-product-actions");
  if(p.id)actions.append(favoriteButton(p));
  const share=el("a","ipc-product-share","Compartilhar pelo WhatsApp");share.href="https://wa.me/?text="+encodeURIComponent(p.nome+" | It Pink Club "+new URL(productHref(p),location.href).href);share.target="_blank";share.rel="noopener noreferrer";actions.append(share);info.append(actions);
  if(available)info.append(productShipping(p,qty));
  else if(p.id)info.append(watchButton(p));
  info.append(el("p","ipc-detail-delivery","O frete final será recalculado no checkout."));
  const reviews=el("details","ipc-detail-care");reviews.append(el("summary","","Avaliações de clientes"),el("p","","Ainda não há avaliações publicadas."));info.append(reviews);
  if(p.categoria==="velas"){
    const care=el("details","ipc-detail-care");care.append(el("summary","","Cuidados com sua vela"),el("p","","Use sobre uma superfície estável e resistente ao calor. Nunca deixe a vela acesa sem supervisão. Mantenha longe de crianças, animais e materiais inflamáveis."));info.append(care);
  }
  layout.append(photo,info);detailPage.append(layout);
  const related=produtos.filter(x=>x.ativo!==false&&x.id!==p.id&&x.categoria===p.categoria&&x.preco>0).slice(0,4);
  if(related.length){
    const section=el("section","ipc-detail-related");section.append(el("h2","","Você também pode gostar"));
    const grid=el("div","ipc-related-grid");
    for(const item of related){const link=el("a","ipc-related-card");link.href=productHref(item);link.append(productPhoto(item),el("strong","",item.nome),el("span","",formatarDinheiro(item.preco)));grid.append(link);}
    section.append(grid);detailPage.append(section);
  }
}


function renderizarProdutos() {
  const termo = busca.value.trim().toLocaleLowerCase("pt-BR");
  const ordemVelas = ["Honey Dreams", "Berry Love", "Vanilla Comfort", "Lavender Calm", "Cinnamon Soul"];
  const normalizar = nome => String(nome).trim().toLowerCase();
  const vitrineProdutos = ordemVelas.map(nome => produtos.find(p => normalizar(p.nome) === normalizar(nome) && p.ativo !== false && p.preco > 0) || {nome, categoria:"velas", tituloCategoria:"Velas aromáticas", descricao:"", preco:0, estoque:0, imagem:IMAGENS_LOCAIS[nome], posicaoImagem:"center", ativo:true, demonstracao:true});
  const filtrados = vitrineProdutos
    .filter((produto) => {
      const correspondeCategoria = produto.categoria === "velas";
      const correspondeBusca = `${produto.nome} ${produto.tituloCategoria} ${produto.descricao}`.toLocaleLowerCase("pt-BR").includes(termo);
      return produto.ativo !== false && correspondeCategoria && correspondeBusca && (produto.preco > 0 || produto.demonstracao);
    })
    .sort((a, b) => {
      const posicaoA = ordemVelas.indexOf(a.nome);
      const posicaoB = ordemVelas.indexOf(b.nome);
      return (posicaoA < 0 ? 999 : posicaoA) - (posicaoB < 0 ? 999 : posicaoB);
    });

  container.replaceChildren();
  vitrine.setAttribute("aria-busy", "false");
  resultado.textContent = filtrados.length
    ? `${filtrados.length} ${filtrados.length === 1 ? "produto disponível" : "produtos disponíveis"} no catálogo.`
    : "Nenhum produto encontrado nesta categoria.";

  if (!filtrados.length) {
    const mensagem = document.createElement("p");
    mensagem.className = "empty";
    mensagem.textContent = "Ainda não há produtos nesta seleção. Tente outra categoria.";
    container.append(mensagem);
    return;
  }

  const fragmento = document.createDocumentFragment();
  filtrados.forEach((produto) => {
    const card = document.createElement("article");
    card.className = "produto-card";

    let imagem;
    if (produto.imagem) {
      imagem = document.createElement("img");
      imagem.className = "imagem-produto";
      const fotoPadronizada = "/images/" + produto.nome.toLowerCase().replace(/\s+/g,"-") + "-bege.webp";
      imagem.onerror = () => { imagem.onerror = null; imagem.src = produto.imagem; };
      imagem.src = normalizar(produto.nome) === "honey dreams" ? IMAGENS_LOCAIS["Honey Dreams"] : fotoPadronizada;
      imagem.alt = `${produto.tituloCategoria}: ${produto.nome} — It Pink Club`;
      imagem.loading = "lazy";
      imagem.style.objectPosition = produto.posicaoImagem;
    } else {
      imagem = document.createElement("div");
      imagem.className = "imagem-produto image-placeholder";
      imagem.setAttribute("role", "img");
      imagem.setAttribute("aria-label", `Foto de ${produto.nome} ainda não cadastrada`);
      imagem.textContent = "Foto em breve";
    }

    const conteudo = document.createElement("div");
    conteudo.className = "produto-conteudo";

    const categoria = document.createElement("p");
    categoria.className = "categoria-produto";
    categoria.textContent = produto.tituloCategoria;

    const titulo = document.createElement("h2");
    const tituloLink=document.createElement("a");tituloLink.href=productHref(produto);tituloLink.textContent=produto.nome;titulo.append(tituloLink);

    const descricao = document.createElement("p");
    descricao.className = "preview-status";
    descricao.textContent = ({"Honey Dreams":"Mel","Berry Love":"Frutas Vermelhas","Vanilla Comfort":"Baunilha","Lavender Calm":"Lavanda","Cinnamon Soul":"Canela"})[produto.nome] || produto.descricao;

    const preco = document.createElement("strong");
    preco.textContent = produto.demonstracao ? "Preço a confirmar" : formatarDinheiro(produto.preco);

    const adicionar = document.createElement("button");
    adicionar.type = "button";
    adicionar.className = "cart-add";
    if (produto.estoque > 0) {
      adicionar.textContent = "🛒 Adicionar ao carrinho";
      adicionar.addEventListener("click", () => adicionarAoCarrinho(produto));
    } else {
      adicionar.textContent = produto.demonstracao ? "Em breve" : "Esgotado";
      adicionar.disabled = true;
    }

    const detailsLink=el("a","ipc-card-detail-link","Ver detalhes");detailsLink.href=productHref(produto);detailsLink.setAttribute("aria-label","Ver detalhes de "+produto.nome);
    const photoLink=el("a","ipc-card-photo-link");photoLink.href=productHref(produto);photoLink.setAttribute("aria-label","Ver "+produto.nome);photoLink.append(imagem);
    conteudo.append(categoria, titulo, descricao, preco, detailsLink, adicionar);
    if(produto.id)conteudo.append(favoriteButton(produto));
    card.append(photoLink, conteudo);
    fragmento.append(card);
  });
  container.append(fragmento);
}

function ajustarCarrinhoAoEstoque() {
  carrinho = carrinho.flatMap(item => {
    const produtoAtual = produtos.find(produto => produto.id === item.id);
    if (!produtoAtual || produtoAtual.estoque <= 0) return [];
    const quantidadeAtual = Math.max(1, Math.floor(Number(item.quantidade) || 1));
    return [{ ...item, quantidade: Math.min(quantidadeAtual, produtoAtual.estoque) }];
  });
  localStorage.setItem("itpinkclub-carrinho", JSON.stringify(carrinho));
}

function salvarCarrinho() {
  localStorage.setItem("itpinkclub-carrinho", JSON.stringify(carrinho));
  renderizarCarrinho();
}
function adicionarAoCarrinho(produto) {
  const existente = carrinho.find(item => item.id === produto.id);
  if (existente && existente.quantidade >= produto.estoque) {
    window.alert("Você já adicionou todo o estoque disponível deste produto.");
    return;
  }
  if (existente) existente.quantidade += 1;
  else carrinho.push({ id: produto.id, nome: produto.nome, preco: produto.preco, imagem: produto.imagem, quantidade: 1 });
  salvarCarrinho();
  carrinhoDialog.showModal();
}
function renderizarCarrinho() {
  const quantidade = carrinho.reduce((total, item) => total + item.quantidade, 0);
  const subtotal = carrinho.reduce((total, item) => total + item.preco * item.quantidade, 0);
  carrinhoContagem.textContent = quantidade;
  carrinhoSubtotal.textContent = formatarDinheiro(subtotal);
  document.querySelector("#carrinho-finalizar").disabled = !carrinho.length;
  carrinhoItens.replaceChildren();
  if (!carrinho.length) {
    const vazio = document.createElement("p");
    vazio.className = "cart-empty";
    vazio.textContent = "Seu carrinho está esperando por você.";
    carrinhoItens.append(vazio);
    return;
  }
  carrinho.forEach(item => {
    const linha = document.createElement("article");
    linha.className = "cart-item";
    const nome = document.createElement("div");
    nome.className = "cart-item-info";
    const titulo = document.createElement("strong");
    titulo.textContent = item.nome;
    const valor = document.createElement("span");
    valor.textContent = formatarDinheiro(item.preco * item.quantidade);
    nome.append(titulo, valor);
    const controles = document.createElement("div");
    controles.className = "cart-quantity";
    const menos = document.createElement("button");
    menos.type = "button"; menos.textContent = "−"; menos.setAttribute("aria-label", "Diminuir quantidade");
    menos.addEventListener("click", () => { item.quantidade -= 1; if (item.quantidade <= 0) carrinho = carrinho.filter(p => p.id !== item.id); salvarCarrinho(); });
    const numero = document.createElement("span"); numero.textContent = item.quantidade;
    const mais = document.createElement("button");
    mais.type = "button"; mais.textContent = "+"; mais.setAttribute("aria-label", "Aumentar quantidade");
    const produtoAtual = produtos.find(produto => produto.id === item.id);
    mais.disabled = !produtoAtual || item.quantidade >= produtoAtual.estoque;
    mais.addEventListener("click", () => {
      const produtoDisponivel = produtos.find(produto => produto.id === item.id);
      if (!produtoDisponivel || item.quantidade >= produtoDisponivel.estoque) {
        mais.disabled = true;
        window.alert("Você atingiu o limite de estoque disponível deste produto.");
        return;
      }
      item.quantidade += 1;
      salvarCarrinho();
    });
    controles.append(menos, numero, mais);
    linha.append(nome, controles);
    carrinhoItens.append(linha);
  });
}
const cepInput=document.querySelector("#checkout-cep");
const quoteButton=document.querySelector("#checkout-quote");
const rateSelect=document.querySelector("#checkout-rate");
const shippingSummary=document.querySelector("#checkout-shipping-summary");
let shippingQuote=null, quoteVersion=0;
const checkoutItems=()=>carrinho.map(item=>({id:item.id,quantity:item.quantidade}));
function resetShipping(){
  quoteVersion++; shippingQuote=null; rateSelect.replaceChildren(new Option("Consulte o CEP primeiro",""));
  rateSelect.disabled=true; checkoutSubmit.disabled=true; shippingSummary.textContent="";
}
const addressLookup=document.querySelector("#checkout-address-lookup");
const addressStatus=document.querySelector("#checkout-address-status");
let addressVersion=0, addressController=null, quoteController=null, autoCepTimer=null;
const postalDigits=()=>cepInput.value.replace(/\D/g,"").slice(0,8);
let lastPostal=postalDigits();
function cancelCepRequests(){
  clearTimeout(autoCepTimer);addressVersion++;
  addressController?.abort();quoteController?.abort();
  addressController=null;quoteController=null;
  addressLookup.disabled=false;quoteButton.disabled=false;
}
function formatCep(){
  const cep=postalDigits();
  cepInput.value=cep.length>5?cep.slice(0,5)+"-"+cep.slice(5):cep;
  return cep;
}
function scheduleCepLookup(){
  clearTimeout(autoCepTimer);
  if(postalDigits().length!==8)return;
  autoCepTimer=setTimeout(()=>{buscarEndereco();consultarFrete();},350);
}
function handleCepChange(){
  const cep=formatCep();
  if(cep===lastPostal)return;
  lastPostal=cep;
  cancelCepRequests();resetShipping();
  for(const key of ["street","number","complement","district","city","state"]) checkoutForm.elements.namedItem(key).value="";
  addressStatus.textContent=cep.length===8?"Consultando endereço e frete automaticamente...":"";
  scheduleCepLookup();
}
cepInput.addEventListener("input",handleCepChange);
cepInput.addEventListener("change",handleCepChange);
async function buscarEndereco(){
  const cep=postalDigits();
  if(cep.length!==8){addressStatus.textContent="Informe um CEP válido.";return;}
  addressController?.abort();
  const controller=new AbortController();addressController=controller;
  const version=++addressVersion;
  const timeout=setTimeout(()=>controller.abort(),8000);
  addressLookup.disabled=true;
  addressStatus.textContent="Buscando endereço...";
  try{
    const response=await fetch("https://viacep.com.br/ws/"+cep+"/json/",{signal:controller.signal});
    const data=await response.json();
    if(!response.ok||data.erro)throw new Error("CEP não localizado.");
    if(version!==addressVersion||cep!==postalDigits())return;
    for(const [key,value] of Object.entries({street:data.logradouro,district:data.bairro,city:data.localidade,state:data.uf})){
      const field=checkoutForm.elements.namedItem(key);
      if(!field.value)field.value=String(value||"");
    }
    const incomplete=["street","district","city","state"].some(key=>!checkoutForm.elements.namedItem(key).value);
    addressStatus.textContent=incomplete?"Endereço localizado. Complete os campos restantes.":"Endereço localizado! Confira os dados e informe o número.";
  }catch(e){if(version===addressVersion)addressStatus.textContent="Não foi possível localizar o endereço. Você pode preenchê-lo manualmente ou tentar novamente.";}
  finally{clearTimeout(timeout);if(version===addressVersion){addressLookup.disabled=false;addressController=null;}}
}
addressLookup.addEventListener("click",()=>{clearTimeout(autoCepTimer);buscarEndereco();if(!shippingQuote&&!quoteController)consultarFrete();});
rateSelect.addEventListener("change",()=>{
  const rate=shippingQuote?.rates.find(r=>r.id===rateSelect.value);
  checkoutSubmit.disabled=!rate;
  shippingSummary.textContent=rate?"Subtotal: "+formatarDinheiro(shippingQuote.subtotal)+" | Frete: "+formatarDinheiro(rate.price)+" | Total: "+formatarDinheiro(shippingQuote.subtotal+rate.price)+(shippingQuote.provisional?" — medidas provisórias de teste.":""):"Selecione uma entrega.";
});
async function consultarFrete(){
  quoteController?.abort();resetShipping();
  const version=quoteVersion,cep=postalDigits();
  if(cep.length!==8){shippingSummary.textContent="Informe um CEP válido.";return;}
  const controller=new AbortController();quoteController=controller;
  const timeout=setTimeout(()=>controller.abort(),20000);
  quoteButton.disabled=true;shippingSummary.textContent="Consultando o Melhor Envio...";
  try{
    const items=checkoutItems();
    const response=await fetch("/api/checkout/shipping-quote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({items,cep}),signal:controller.signal});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!Array.isArray(data.rates))throw new Error(data.error||"Frete indisponível. Use a versão de testes da Vercel.");
    if(version!==quoteVersion||cep!==postalDigits())return;
    shippingQuote={...data,itemsKey:JSON.stringify(items)};
    if(!data.rates.length){shippingSummary.textContent="Nenhuma opção de entrega disponível para este CEP.";return;}
    rateSelect.replaceChildren(new Option("Selecione uma opção",""),...data.rates.map(r=>new Option([r.company,r.name,formatarDinheiro(r.price),r.days?r.days+" dias úteis":""].filter(Boolean).join(" — "),r.id)));
    rateSelect.disabled=false;shippingSummary.textContent=data.provisional?"Cotação de teste com medidas provisórias.":"Cotação de teste. Selecione a entrega.";
  }catch(e){if(version===quoteVersion)shippingSummary.textContent=e.name==="AbortError"?"A consulta demorou demais. Tente calcular novamente.":e.message;}
  finally{clearTimeout(timeout);if(version===quoteVersion){quoteButton.disabled=false;quoteController=null;}}
}
quoteButton.addEventListener("click",()=>{clearTimeout(autoCepTimer);if(!addressController&&!checkoutForm.elements.namedItem("city").value)buscarEndereco();consultarFrete();});
document.querySelector("#carrinho-toggle").addEventListener("click", () => carrinhoDialog.showModal());
document.querySelector("#carrinho-fechar").addEventListener("click", () => carrinhoDialog.close());
document.querySelector("#carrinho-finalizar").addEventListener("click", () => {
  if (!carrinho.length) return;
  carrinhoDialog.close();
  checkoutMessage.textContent = "";
  resetShipping();
  checkoutDialog.showModal();
  if(postalDigits().length===8)scheduleCepLookup();
});
checkoutDialog.addEventListener("close",()=>{cancelCepRequests();resetShipping();});
document.querySelector("#checkout-fechar").addEventListener("click", () => checkoutDialog.close());
checkoutDialog.addEventListener("click", evento => { if (evento.target === checkoutDialog) checkoutDialog.close(); });
function pixPayload(formData, selected) {
  return {
    items: carrinho.map(item => ({ id: item.id, quantity: item.quantidade })),
    buyer: { name: formData.get("name"), email: formData.get("email"), phone: formData.get("phone") },
    address: Object.fromEntries(["street","number","complement","district","city","state"].map(key => [key, formData.get(key)])),
    shipping: { cep: shippingQuote.cep, id: selected.id, price: selected.price, subtotal: shippingQuote.subtotal }
  };
}
function displayPixDetails(data) {
  if (data.qr_code_base64) {
    pixPaymentImage.src = "data:image/jpeg;base64," + data.qr_code_base64;
    pixPaymentImage.hidden = false;
  }
  if (data.qr_code) {
    pixPaymentCode.value = data.qr_code;
    pixPaymentCode.hidden = false;
    pixPaymentCopy.hidden = false;
  }
  if (data.ticket_url) {
    pixPaymentRetry.dataset.ticketUrl = data.ticket_url;
  }
}
async function consultPixStatus() {
  if (!pixOrderId) return;
  try {
    const response = await fetch("/api/checkout/create-preference", {
      method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ action: "payment_status", order_id: pixOrderId })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((typeof data.error === "string" ? data.error : data.error?.description) || "Não foi possível consultar o Pix no Asaas.");
    displayPixDetails(data);
    if (data.status === "approved") {
      pixPaymentStatus.textContent = "Pix confirmado! Seu pedido de teste foi aprovado. ♡";
      checkoutMessage.textContent = "Pagamento confirmado com sucesso.";
      checkoutSubmit.textContent = "Pagamento aprovado";
      pixPaymentRetry.disabled = true;
      sessionStorage.removeItem("itpinkclub-pix-order");
      return;
    }
    if (["failed","canceled","refunded","charged_back"].includes(data.status)) {
      pixPaymentStatus.textContent = data.message || "Este Pix não está mais disponível.";
      checkoutSubmit.disabled = false;
      checkoutSubmit.textContent = "Tentar outro pagamento";
      checkoutForm.querySelectorAll('input[name="payment_method"]').forEach(input => { input.disabled = false; });
      return;
    }
    if (data.qr_code || data.qr_code_base64) {
      pixQrAttempts = 0;
      pixPaymentStatus.textContent = "QR Code pronto. Escaneie ou copie o código Pix. Aguardando confirmação.";
      pixPollTimer = window.setTimeout(consultPixStatus, 7000);
      return;
    }
    pixQrAttempts += 1;
    if (pixQrAttempts >= 3) {
      pixPaymentStatus.textContent = "O Asaas ainda não disponibilizou o QR Code Pix. Nenhuma cobrança foi confirmada. Você pode tentar novamente em instantes.";
      checkoutSubmit.disabled = false;
      checkoutSubmit.textContent = "Tentar Pix novamente";
      checkoutForm.querySelectorAll('input[name="payment_method"]').forEach(input => { input.disabled = false; });
      return;
    }
    pixPaymentStatus.textContent = "O Asaas ainda não retornou o QR Code. Fazendo mais uma consulta...";
    pixPollTimer = window.setTimeout(consultPixStatus, 5000);
  } catch (error) {
    pixPaymentStatus.textContent = error.message || "Não foi possível consultar o Pix. Tente novamente.";
    pixPollTimer = window.setTimeout(consultPixStatus, 12000);
  }
}
async function createPixPayment(payload) {
  pixPaymentPanel.hidden = false;
  pixPaymentStatus.textContent = "Gerando seu Pix de teste...";
  pixPaymentImage.hidden = true;
  pixPaymentCode.hidden = true;
  pixPaymentCopy.hidden = true;
  pixPaymentRetry.disabled = false;
  const response = await fetch("/api/checkout/create-preference", {
    method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ ...payload, action: "pix_create" })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.order_id) throw new Error((typeof data.error === "string" ? data.error : data.error?.description) || "Não foi possível gerar o Pix no Asaas.");
  pixOrderId = data.order_id;
  pixQrAttempts = 0;
  checkoutForm.querySelectorAll('input[name="payment_method"]').forEach(input => { input.disabled = true; });
  sessionStorage.setItem("itpinkclub-pix-order", pixOrderId);
  displayPixDetails(data);
  pixPaymentStatus.textContent = data.qr_code ? "Escaneie o QR Code ou copie o código Pix. Aguardando confirmação." : "Pix criado. Buscando o QR Code...";
  checkoutSubmit.textContent = "Aguardando pagamento Pix...";
  await consultPixStatus();
}
checkoutForm.addEventListener("submit", async evento => {
  evento.preventDefault();
  if (!carrinho.length) { checkoutMessage.textContent = "Seu carrinho está vazio."; return; }
  const selected = shippingQuote?.rates.find(r => r.id === rateSelect.value);
  if (!selected || shippingQuote.cep !== cepInput.value.replace(/\D/g, "") || shippingQuote.itemsKey !== JSON.stringify(checkoutItems())) {
    resetShipping(); checkoutMessage.textContent = "Calcule novamente o frete."; return;
  }
  checkoutSubmit.disabled = true;
  checkoutSubmit.textContent = "Preparando pagamento...";
  checkoutMessage.textContent = "Conferindo preços e estoque da loja...";
  try {
    const formData = new FormData(checkoutForm);
    const payload = pixPayload(formData, selected);
    const method = checkoutForm.querySelector('input[name="payment_method"]:checked')?.value || "card";
    if (method === "pix") {
      if (pixPollTimer) window.clearTimeout(pixPollTimer);
      await createPixPayment(payload);
      checkoutMessage.textContent = "";
      return;
    }
    const response = await fetch("/api/checkout/create-preference", {
      method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ ...payload, action: "card_create" })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.checkout_url) throw new Error((typeof data.error === "string" ? data.error : data.error?.description) || "Não foi possível iniciar o pagamento pelo Asaas.");
    window.location.assign(data.checkout_url);
  } catch (erro) {
    const message = erro.message || "Não foi possível iniciar o pagamento.";
    checkoutMessage.textContent = message;
    if (checkoutForm.querySelector('input[name="payment_method"]:checked')?.value === "pix") {
      pixPaymentPanel.hidden = false;
      pixPaymentStatus.textContent = message;
      pixPaymentImage.hidden = true;
      pixPaymentCode.hidden = true;
      pixPaymentCopy.hidden = true;
      checkoutForm.querySelectorAll('input[name="payment_method"]').forEach(input => { input.disabled = false; });
    }
    checkoutSubmit.disabled = !shippingQuote?.rates.some(r => r.id === rateSelect.value);
    checkoutSubmit.textContent = "Tentar novamente";
  }
});
checkoutForm.querySelectorAll('input[name="payment_method"]').forEach(input => {
  input.addEventListener("change", () => {
    checkoutSubmit.textContent = input.value === "pix" ? "Gerar Pix" : "Ir para o pagamento com cartão";
    checkoutSubmit.disabled = !shippingQuote?.rates.some(r => r.id === rateSelect.value);
    if (input.value === "card") pixPaymentPanel.hidden = true;
  });
});
pixPaymentCopy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(pixPaymentCode.value);
    pixPaymentCopy.textContent = "Código copiado!";
  } catch {
    pixPaymentCode.focus(); pixPaymentCode.select();
    pixPaymentStatus.textContent = "Selecione e copie o código Pix manualmente.";
  }
});
pixPaymentRetry.addEventListener("click", () => {
  if (pixPollTimer) window.clearTimeout(pixPollTimer);
  pixQrAttempts = 0;
  consultPixStatus();
});

async function confirmarRetornoCheckout() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("checkout") !== "return") return;
  const orderId = params.get("order_id");
  const paymentId = params.get("payment_id") || params.get("collection_id");
  const aviso = document.createElement("div");
  aviso.className = "checkout-return";
  aviso.setAttribute("role", "status");
  aviso.textContent = "Estamos verificando o pagamento pelo Asaas...";
  document.querySelector("main").prepend(aviso);
  if (!orderId || !paymentId) { aviso.textContent = "O pagamento ainda não foi confirmado. Se você concluiu a operação, aguarde alguns instantes e entre em contato com a loja informando seu pedido."; return; }
  try {
    const response = await fetch("/api/checkout/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order_id: orderId, payment_id: paymentId }) });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.status === "approved") {
      aviso.textContent = "Pagamento de teste aprovado! Seu pedido foi confirmado. Obrigada por comprar na It Pink Club ♡";
      window.history.replaceState({}, "", window.location.pathname + window.location.hash);
      return;
    } else { aviso.textContent = data.error || data.message || "Pagamento ainda não aprovado. Você pode atualizar esta página em instantes."; }
  } catch { aviso.textContent = "Não foi possível consultar o pagamento agora. Atualize a página em instantes."; }
  aviso.append(document.createElement("br"), document.createTextNode("Pedido de teste: " + orderId));
  const retry = document.createElement("button");
  retry.type = "button"; retry.className = "cart-checkout"; retry.textContent = "Consultar pagamento novamente";
  retry.addEventListener("click", () => window.location.reload());
  aviso.append(document.createElement("br"), retry);
}

// Process the Asaas payment return as soon as the storefront module loads.
confirmarRetornoCheckout();

carrinhoDialog.addEventListener("click", evento => {
  if (evento.target === carrinhoDialog) carrinhoDialog.close();
});
renderizarCarrinho();

botoesCategoria.forEach((botao) => {
  botao.addEventListener("click", () => {
    categoriaAtiva = botao.dataset.categoria;
    botoesCategoria.forEach((item) => {
      const ativa = item === botao;
      item.classList.toggle("is-active", ativa);
      item.setAttribute("aria-pressed", String(ativa));
    });
    renderizarProdutos();
    if (botao.classList.contains("category-item")) {
      vitrine.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
});

busca.addEventListener("input", renderizarProdutos);

document.querySelector(".search-toggle").addEventListener("click", () => {
  if(detailMode){location.href=homeHref("#colecao");return;}
  document.querySelector(".search-label").hidden = false;
  document.querySelector(".search-field").hidden = false;
  resultado.hidden = false;
  busca.scrollIntoView({ behavior: "smooth", block: "center" });
  busca.focus({ preventScroll: true });
});

const menuToggle = document.querySelector(".menu-toggle");
const menu = document.querySelector("#primary-nav");

function fecharMenu() {
  menu.hidden = true;
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", "Abrir menu");
}

menuToggle.addEventListener("click", () => {
  const aberto = menuToggle.getAttribute("aria-expanded") === "true";
  menu.hidden = aberto;
  menuToggle.setAttribute("aria-expanded", String(!aberto));
  menuToggle.setAttribute("aria-label", aberto ? "Abrir menu" : "Fechar menu");
  if (!aberto) {
    menu.querySelector("a").focus();
  }
});

menu.addEventListener("click", (evento) => {
  if (evento.target instanceof HTMLAnchorElement) {
    fecharMenu();
  }
});

document.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape" && !menu.hidden) {
    fecharMenu();
    menuToggle.focus();
  }
});

const bannerCarousel = document.querySelector(".hero-banner");
if (bannerCarousel) {
  const bannerSlides = [...bannerCarousel.querySelectorAll(".hero-banner-slide")];
  const bannerIndicators = [...bannerCarousel.querySelectorAll(".hero-banner-indicator")];
  const bannerCtaSourceBounds = { left: .063, top: .628, width: .258, height: .089 };
  let bannerAtivo = 0;
  
  function posicionarCtaBanner(slide) {
    const image = slide.querySelector(".hero-banner-image");
    const art = slide.querySelector(".hero-banner-art");
    const cta = slide.querySelector(".hero-banner-cta");
    const artBounds = art.getBoundingClientRect();
    if (!image.complete || !image.naturalWidth || !artBounds.width || !artBounds.height) {
      return;
    }
  
    const scale = Math.max(artBounds.width / image.naturalWidth, artBounds.height / image.naturalHeight);
    const imageWidth = image.naturalWidth * scale;
    const imageHeight = image.naturalHeight * scale;
    const offsetX = (artBounds.width - imageWidth) * .5;
    const offsetY = (artBounds.height - imageHeight) * .5;
    const left = offsetX + bannerCtaSourceBounds.left * imageWidth;
    const top = offsetY + bannerCtaSourceBounds.top * imageHeight;
  
    cta.style.left = `${left / artBounds.width * 100}%`;
    cta.style.top = `${top / artBounds.height * 100}%`;
    cta.style.width = `${bannerCtaSourceBounds.width * imageWidth / artBounds.width * 100}%`;
    cta.style.height = `${bannerCtaSourceBounds.height * imageHeight / artBounds.height * 100}%`;
  }
  
  function mostrarBanner(indice) {
    bannerAtivo = (indice + bannerSlides.length) % bannerSlides.length;
    bannerSlides.forEach((slide, index) => {
      const ativo = index === bannerAtivo;
      slide.hidden = !ativo;
      slide.setAttribute("aria-hidden", String(!ativo));
    });
    bannerIndicators.forEach((indicador, index) => {
      indicador.setAttribute("aria-pressed", String(index === bannerAtivo));
    });
    posicionarCtaBanner(bannerSlides[bannerAtivo]);
  }
  
  bannerSlides.forEach((slide) => {
    slide.querySelector(".hero-banner-image").addEventListener("load", () => {
      if (!slide.hidden) {
        posicionarCtaBanner(slide);
      }
    });
  });
  
  window.addEventListener("resize", () => {
    posicionarCtaBanner(bannerSlides[bannerAtivo]);
  });
  
  bannerCarousel.querySelector(".hero-banner-previous").addEventListener("click", () => {
    mostrarBanner(bannerAtivo - 1);
  });
  
  bannerCarousel.querySelector(".hero-banner-next").addEventListener("click", () => {
    mostrarBanner(bannerAtivo + 1);
  });
  
  bannerIndicators.forEach((indicador, index) => {
    indicador.addEventListener("click", () => {
      mostrarBanner(index);
    });
  });
  
  bannerCarousel.addEventListener("keydown", (evento) => {
    if (evento.key === "ArrowLeft") {
      evento.preventDefault();
      mostrarBanner(bannerAtivo - 1);
    } else if (evento.key === "ArrowRight") {
      evento.preventDefault();
      mostrarBanner(bannerAtivo + 1);
    }
  });
  
  mostrarBanner(bannerAtivo);
  
}

onSnapshot(collection(db, "itpinkclub_catalogo"), (snapshot) => {
  produtos = snapshot.docs.map((documento) => {
    const dados = documento.data();
    return {
      id: documento.id,
      nome: String(dados.nome || "Produto"),
      categoria: String(dados.categoria || ""),
      tituloCategoria: CATEGORIAS[dados.categoria] || "It Pink Club",
      descricao: String(dados.descricao || ""),
      preco: Number(dados.preco || 0),
      estoque: Math.max(0, Number(dados.estoque || 0)),
      imagem: String(dados.imagem || IMAGENS_LOCAIS[String(dados.nome || "")] || ""),
      fotos: Array.isArray(dados.fotos)?dados.fotos.filter(x=>typeof x==="string").slice(0,5):[],
      atributos: dados.atributos||{},
      posicaoImagem: "center",
      destaque: dados.destaque === true,
      ativo: dados.ativo !== false
    };
  });
  ajustarCarrinhoAoEstoque();
  renderizarProdutos();
  renderizarCarrinho();
  renderDetail();
  showRestockNotices();
}, (erro) => {
  renderDetail(true);
  console.error("Não foi possível carregar os produtos do catálogo.", erro);
  vitrine.setAttribute("aria-busy", "false");
  resultado.textContent = "Não foi possível carregar os produtos agora.";
  container.replaceChildren();
  const mensagem = document.createElement("p");
  mensagem.className = "empty";
  mensagem.textContent = "Confira sua conexão ou tente novamente em instantes.";
  container.append(mensagem);
});
