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
    titulo.textContent = produto.nome;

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

    conteudo.append(categoria, titulo, descricao, preco, adicionar);
    card.append(imagem, conteudo);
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
let addressVersion=0;
cepInput.addEventListener("input",()=>{
  resetShipping(); addressVersion++;
  for(const key of ["street","number","complement","district","city","state"]) checkoutForm.elements.namedItem(key).value="";
  addressStatus.textContent="";
});
addressLookup.addEventListener("click",async()=>{
  const cep=cepInput.value.replace(/\D/g,"");
  if(!/^\d{8}$/.test(cep)){addressStatus.textContent="Informe um CEP válido.";return;}
  const version=++addressVersion;
  addressLookup.disabled=true;
  addressStatus.textContent="Buscando endereço...";
  try{
    const response=await fetch("https://viacep.com.br/ws/"+cep+"/json/",{signal:AbortSignal.timeout(8000)});
    const data=await response.json();
    if(!response.ok||data.erro) throw new Error("CEP não localizado.");
    if(version!==addressVersion)return;
    for(const [key,value] of Object.entries({street:data.logradouro,district:data.bairro,city:data.localidade,state:data.uf})){
      const field=checkoutForm.elements.namedItem(key);
      if(!field.value) field.value=String(value||"");
    }
    addressStatus.textContent="Confira o endereço e preencha os campos restantes.";
  }catch(e){if(version===addressVersion)addressStatus.textContent="Não foi possível localizar o endereço. Você pode preenchê-lo manualmente.";}
  finally{addressLookup.disabled=false;}
});
rateSelect.addEventListener("change",()=>{
  const rate=shippingQuote?.rates.find(r=>r.id===rateSelect.value);
  checkoutSubmit.disabled=!rate;
  shippingSummary.textContent=rate?"Subtotal: "+formatarDinheiro(shippingQuote.subtotal)+" | Frete: "+formatarDinheiro(rate.price)+" | Total: "+formatarDinheiro(shippingQuote.subtotal+rate.price)+(shippingQuote.provisional?" — medidas provisórias de teste.":""):"Selecione uma entrega.";
});
quoteButton.addEventListener("click",async()=>{
  resetShipping(); const version=quoteVersion;
  const cep=cepInput.value.replace(/\D/g,"");
  if(!/^\d{8}$/.test(cep)){shippingSummary.textContent="Informe um CEP válido.";return;}
  quoteButton.disabled=true; shippingSummary.textContent="Consultando o Melhor Envio...";
  try{
    const items=checkoutItems();
    const response=await fetch("/api/checkout/shipping-quote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({items,cep})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!Array.isArray(data.rates))throw new Error(data.error||"Frete indisponível. Use a versão de testes da Vercel.");
    if(version!==quoteVersion)return;
    shippingQuote={...data,itemsKey:JSON.stringify(items)};
    if(!data.rates.length){shippingSummary.textContent="Nenhuma opção de entrega disponível para este CEP.";return;}
    rateSelect.replaceChildren(new Option("Selecione uma opção",""),...data.rates.map(r=>new Option([r.company,r.name,formatarDinheiro(r.price),r.days?r.days+" dias úteis":""].filter(Boolean).join(" — "),r.id)));
    rateSelect.disabled=false; shippingSummary.textContent=data.provisional?"Cotação de teste com medidas provisórias.":"Cotação de teste. Selecione a entrega.";
  }catch(e){if(version===quoteVersion)shippingSummary.textContent=e.message;}finally{quoteButton.disabled=false;}
});
document.querySelector("#carrinho-toggle").addEventListener("click", () => carrinhoDialog.showModal());
document.querySelector("#carrinho-fechar").addEventListener("click", () => carrinhoDialog.close());
document.querySelector("#carrinho-finalizar").addEventListener("click", () => {
  if (!carrinho.length) return;
  carrinhoDialog.close();
  checkoutMessage.textContent = "";
  resetShipping();
  checkoutDialog.showModal();
});
document.querySelector("#checkout-fechar").addEventListener("click", () => checkoutDialog.close());
checkoutDialog.addEventListener("click", evento => { if (evento.target === checkoutDialog) checkoutDialog.close(); });
checkoutForm.addEventListener("submit", async evento => {
  evento.preventDefault();
  if (!carrinho.length) { checkoutMessage.textContent = "Seu carrinho está vazio."; return; }
  const selected=shippingQuote?.rates.find(r=>r.id===rateSelect.value);
  if(!selected||shippingQuote.cep!==cepInput.value.replace(/\D/g,"")||shippingQuote.itemsKey!==JSON.stringify(checkoutItems())){resetShipping();checkoutMessage.textContent="Calcule novamente o frete.";return;}
  checkoutSubmit.disabled = true;
  checkoutSubmit.textContent = "Preparando pagamento...";
  checkoutMessage.textContent = "Conferindo preços e estoque da loja...";
  try {
    const formData = new FormData(checkoutForm);
    const response = await fetch("/api/checkout/create-preference", {
      method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ items: carrinho.map(item => ({ id: item.id, quantity: item.quantidade })), buyer: { name: formData.get("name"), email: formData.get("email"), phone: formData.get("phone") }, address: Object.fromEntries(["street","number","complement","district","city","state"].map(key=>[key,formData.get(key)])), shipping: { cep: shippingQuote.cep, id: selected.id, price: selected.price, subtotal: shippingQuote.subtotal } })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.checkout_url) throw new Error(data.error || "Não foi possível iniciar o pagamento.");
    window.location.assign(data.checkout_url);
  } catch (erro) {
    checkoutMessage.textContent = erro.message || "Não foi possível iniciar o pagamento.";
    checkoutSubmit.disabled = !shippingQuote?.rates.some(r=>r.id===rateSelect.value);
    checkoutSubmit.textContent = "Tentar novamente";
  }
});
async function confirmarRetornoCheckout() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("checkout") !== "return") return;
  const orderId = params.get("order_id");
  const paymentId = params.get("payment_id") || params.get("collection_id");
  const aviso = document.createElement("div");
  aviso.className = "checkout-return";
  aviso.setAttribute("role", "status");
  aviso.textContent = "Estamos verificando o retorno do Mercado Pago...";
  document.querySelector("main").prepend(aviso);
  if (!orderId || !paymentId) { aviso.textContent = "O pagamento ainda não foi confirmado. Se você concluiu a operação, aguarde alguns instantes e entre em contato com a loja informando seu pedido."; return; }
  try {
    const response = await fetch("/api/checkout/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order_id: orderId, payment_id: paymentId }) });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.status === "approved") {
      carrinho = []; salvarCarrinho(); aviso.textContent = "Pagamento aprovado! Seu pedido foi confirmado. Obrigada por comprar na It Pink Club ♡";
    } else { aviso.textContent = data.error || data.message || "Pagamento ainda não aprovado. Você pode atualizar esta página em instantes."; }
  } catch { aviso.textContent = "Não foi possível consultar o pagamento agora. Atualize a página em instantes."; }
  window.history.replaceState({}, "", window.location.pathname + window.location.hash);
}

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
      imagem: String(IMAGENS_LOCAIS[String(dados.nome || "")] || dados.imagem || ""),
      posicaoImagem: "center",
      destaque: dados.destaque === true,
      ativo: dados.ativo !== false
    };
  });
  ajustarCarrinhoAoEstoque();
  renderizarProdutos();
  renderizarCarrinho();
}, (erro) => {
  console.error("Não foi possível carregar os produtos do catálogo.", erro);
  vitrine.setAttribute("aria-busy", "false");
  resultado.textContent = "Não foi possível carregar os produtos agora.";
  container.replaceChildren();
  const mensagem = document.createElement("p");
  mensagem.className = "empty";
  mensagem.textContent = "Confira sua conexão ou tente novamente em instantes.";
  container.append(mensagem);
});
