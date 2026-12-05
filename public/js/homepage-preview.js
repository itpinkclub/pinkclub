import { db } from "./firebase.js";
import { collection, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const produtosFixos = [
  {
    nome: "Cinnamon Soul",
    categoria: "velas",
    tituloCategoria: "Velas aromáticas",
    descricao: "Um toque acolhedor para deixar seus momentos ainda mais especiais.",
    imagem: "assets/products/cinnamon-soul.webp",
    posicaoImagem: "center",
    ativo: true
  },
  {
    nome: "Berry Love",
    categoria: "velas",
    tituloCategoria: "Velas aromáticas",
    descricao: "Uma escolha cheia de personalidade para perfumar seus momentos.",
    imagem: "assets/products/berry-love.webp",
    posicaoImagem: "center",
    ativo: true
  },
  {
    nome: "Vanilla Comfort",
    categoria: "velas",
    tituloCategoria: "Velas aromáticas",
    descricao: "Delicadeza e aconchego em um detalhe especial para sua casa.",
    imagem: "assets/products/vanilla-comfort.webp",
    posicaoImagem: "center",
    ativo: true
  },
  {
    nome: "Lavender Calm",
    categoria: "velas",
    tituloCategoria: "Velas aromáticas",
    descricao: "Um convite para desacelerar e aproveitar pequenos momentos.",
    imagem: "assets/products/lavender-calm.webp",
    posicaoImagem: "center",
    ativo: true
  }
];

let produtos = [];
let carrinho = JSON.parse(localStorage.getItem("itpinkclub-carrinho") || "[]");
const carrinhoDialog = document.querySelector("#carrinho-dialog");
const carrinhoItens = document.querySelector("#carrinho-itens");
const carrinhoContagem = document.querySelector("#carrinho-contagem");
const carrinhoSubtotal = document.querySelector("#carrinho-subtotal");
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
  // Na vitrine inicial aparecem somente as quatro velas fixas.
  // Produtos cadastrados entram apenas quando o cliente abre sua categoria.
  const base = categoriaAtiva === "todos"
    ? produtosFixos
    : [...produtosFixos, ...produtos];
  const filtrados = base.filter((produto) => {
    const correspondeCategoria = categoriaAtiva === "todos"
      ? produtosFixos.includes(produto)
      : produto.categoria === categoriaAtiva;
    const correspondeBusca = `${produto.nome} ${produto.tituloCategoria} ${produto.descricao}`.toLocaleLowerCase("pt-BR").includes(termo);
    return produto.ativo !== false && correspondeCategoria && correspondeBusca;
  });

  container.replaceChildren();
  vitrine.setAttribute("aria-busy", "false");
  resultado.textContent = filtrados.length
    ? `${filtrados.length} ${filtrados.length === 1 ? "item na prévia" : "itens na prévia"}.`
    : "Nenhum item encontrado nesta prévia.";

  if (!filtrados.length) {
    const mensagem = document.createElement("p");
    mensagem.className = "empty";
    mensagem.textContent = "Nenhum produto nesta seleção. Tente outra categoria ou busca.";
    container.append(mensagem);
    return;
  }

  const fragmento = document.createDocumentFragment();
  filtrados.forEach((produto) => {
    const card = document.createElement("article");
    card.className = "produto-card preview-card";

    let imagem;
    if (produto.imagem) {
      imagem = document.createElement("img");
      imagem.className = "imagem-produto";
      imagem.src = produto.imagem;
      imagem.alt = `${produto.tituloCategoria}: ${produto.nome} — It Pink Club`;
      imagem.loading = "lazy";
      imagem.style.objectPosition = produto.posicaoImagem;
    } else {
      imagem = document.createElement("div");
      imagem.className = "imagem-produto image-placeholder";
      imagem.setAttribute("role", "img");
      imagem.setAttribute("aria-label", `Foto original de ${produto.nome} ainda não fornecida`);
      imagem.textContent = "Foto original em definição";
    }

    const conteudo = document.createElement("div");
    conteudo.className = "produto-conteudo";

    const titulo = document.createElement("h2");
    titulo.textContent = produto.nome;

    const descricao = document.createElement("p");
    descricao.className = "preview-status";
    descricao.textContent = produto.descricao;

    const categoria = document.createElement("p");
    categoria.className = "categoria-produto";
    categoria.textContent = produto.tituloCategoria;

    const detalhe = document.createElement("span");
    detalhe.className = "preview-status";
    detalhe.textContent = "Um toque especial para seus momentos";

    conteudo.append(categoria, titulo, descricao, detalhe);
    if (produto.id && produto.preco > 0) {
      const preco = document.createElement("strong");
      preco.textContent = formatarDinheiro(produto.preco);
      const adicionar = document.createElement("button");
      adicionar.type = "button";
      adicionar.className = "cart-add";
      adicionar.textContent = "Adicionar ao carrinho";
      adicionar.addEventListener("click", () => adicionarAoCarrinho(produto));
      conteudo.append(preco, adicionar);
    } else if (produto.id) {
      const aviso = document.createElement("span");
      aviso.className = "preview-status";
      aviso.textContent = "Preço sob consulta";
      conteudo.append(aviso);
    }
    card.append(imagem, conteudo);
    fragmento.append(card);
  });
  container.append(fragmento);
}


function salvarCarrinho() {
  localStorage.setItem("itpinkclub-carrinho", JSON.stringify(carrinho));
  renderizarCarrinho();
}
function adicionarAoCarrinho(produto) {
  const existente = carrinho.find(item => item.id === produto.id);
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
    mais.addEventListener("click", () => { item.quantidade += 1; salvarCarrinho(); });
    controles.append(menos, numero, mais);
    linha.append(nome, controles);
    carrinhoItens.append(linha);
  });
}
document.querySelector("#carrinho-toggle").addEventListener("click", () => carrinhoDialog.showModal());
document.querySelector("#carrinho-fechar").addEventListener("click", () => carrinhoDialog.close());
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

onSnapshot(collection(db, "itpinkclub_produtos"), (snapshot) => {
  produtos = snapshot.docs.map((documento) => {
    const dados = documento.data();
    return {
      id: documento.id,
      nome: String(dados.nome || "Produto"),
      categoria: String(dados.categoria || ""),
      tituloCategoria: CATEGORIAS[dados.categoria] || "It Pink Club",
      descricao: String(dados.descricao || ""),
      preco: Number(dados.preco || 0),
      imagem: String(dados.imagem || ""),
      posicaoImagem: "center",
      destaque: dados.destaque === true,
      ativo: dados.ativo !== false
    };
  });
  renderizarProdutos();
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
