import { auth, db } from "./firebase.js";
import { collection, doc, onSnapshot, serverTimestamp, writeBatch, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const ADMIN_UID = "WMp3gvu3zuegZLDAuqTPLQUDVJ62";
const CATEGORIAS = Object.freeze({
  "velas": "Velas", "sabonetes": "Sabonetes", "sais-banho": "Sais de banho",
  "kits-casamento": "Kits — casamento", "kits-aniversario": "Kits — aniversário",
  "kits-corporativos": "Kits — corporativos"
});
const $ = (seletor) => document.querySelector(seletor);
const login = $("#login"), painel = $("#painel"), formLogin = $("#form-login"), form = $("#form-produto"), lista = $("#lista");
let cancelarProdutos = null, produtosAtuais = [];
const mostrarMensagem = (seletor, texto, erro = false) => { const el = $(seletor); el.textContent = texto; el.classList.toggle("erro", erro); };
const escapar = (texto) => String(texto ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);
const dinheiro = (valor) => Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const numero = (id) => Number($(id).value);
const valorTexto = (id) => $(id).value.trim();

async function enviarImagem(arquivo) {
  if (!arquivo) return "";
  if (!["image/jpeg", "image/png", "image/webp"].includes(arquivo.type)) {
    throw new Error("Envie uma imagem JPG, PNG ou WEBP.");
  }
  if (arquivo.size > 8 * 1024 * 1024) throw new Error("A imagem deve ter no máximo 8 MB.");
  const usuario = auth.currentUser;
  if (!usuario) throw new Error("Sua sessão expirou. Entre novamente no painel.");

  const token = await usuario.getIdToken();
  const assinaturaResponse = await fetch("/api/cloudinary/sign-upload", {
    method: "POST",
    headers: { "Authorization": "Bearer " + token, "Accept": "application/json" }
  });
  const assinatura = await assinaturaResponse.json().catch(() => ({}));
  if (!assinaturaResponse.ok || !assinatura.signature) {
    throw new Error(assinatura.error || "Não foi possível autorizar o envio da imagem.");
  }

  const dados = new FormData();
  dados.append("file", arquivo);
  dados.append("api_key", assinatura.apiKey);
  dados.append("timestamp", String(assinatura.timestamp));
  dados.append("folder", assinatura.folder);
  dados.append("allowed_formats", assinatura.allowedFormats);
  dados.append("signature", assinatura.signature);

  const resposta = await fetch(`https://api.cloudinary.com/v1_1/${assinatura.cloudName}/image/upload`, {
    method: "POST",
    body: dados
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok || !corpo.secure_url) {
    throw new Error(corpo.error?.message || "Não foi possível enviar a imagem.");
  }
  return corpo.secure_url;
}
function limparFormulario() {
  form.reset(); $("#id-produto").value = ""; $("#ativo").checked = true; $("#estoque").value = "0"; $("#estoque-minimo").value = "3";
  $("#form-titulo").textContent = "Cadastrar produto"; $("#imagem-atual").textContent = "Envie uma foto nítida do produto (máximo 8 MB).";
  $("#fotos-atuais").textContent="Adicione fotos de outros ângulos ou detalhes do mesmo produto. Máximo 8 MB por foto.";
  $("#cancelar").hidden = true; mostrarMensagem("#mensagem-form", "");
}
function atualizarResumo(produtos) {
  $("#total-produtos").textContent = produtos.length;
  $("#total-ativos").textContent = produtos.filter(p => p.ativo !== false).length;
  $("#total-baixo").textContent = produtos.filter(p => p.ativo !== false && Number(p.estoque || 0) <= Number(p.estoqueMinimo ?? 3)).length;
}
function renderizarLista() {
  const termo = $("#filtro-produtos").value.trim().toLocaleLowerCase("pt-BR");
  const filtrados = produtosAtuais.filter(p => `${p.nome || ""} ${p.sku || ""} ${CATEGORIAS[p.categoria] || p.categoria || ""}`.toLocaleLowerCase("pt-BR").includes(termo));
  lista.innerHTML = filtrados.length ? filtrados.map(p => {
    const baixo = Number(p.estoque || 0) <= Number(p.estoqueMinimo ?? 3);
    return `<article class="item-produto">
      <img src="${escapar(p.imagem || "https://placehold.co/120x120/fff0f7/d97896?text=Pink")}" alt="">
      <div class="produto-info"><h3>${escapar(p.nome || "Produto")}</h3>
      <p>${escapar(CATEGORIAS[p.categoria] || p.categoria || "Sem categoria")} · ${p.ativo === false ? "Inativo" : "Ativo"}${p.destaque ? " · Destaque" : ""}</p>
      <p class="produto-numeros"><strong>${dinheiro(p.preco)}</strong> · <span class="${baixo ? "estoque-baixo" : ""}">Estoque: ${Number(p.estoque || 0)}</span></p></div>
      <div class="item-acoes"><button type="button" data-editar="${encodeURIComponent(p.id)}">Editar</button><button class="perigo" type="button" data-excluir="${encodeURIComponent(p.id)}">Excluir</button></div>
    </article>`;
  }).join("") : '<p class="vazio">Nenhum produto encontrado.</p>';
  lista.querySelectorAll("[data-editar]").forEach(b => b.addEventListener("click", () => editar(produtosAtuais.find(p => p.id === decodeURIComponent(b.dataset.editar)))));
  lista.querySelectorAll("[data-excluir]").forEach(b => b.addEventListener("click", () => excluir(decodeURIComponent(b.dataset.excluir))));
}
function dadosPublicos(produto) {
  return {
    nome: produto.nome || "",
    categoria: produto.categoria || "",
    descricao: produto.descricao || "",
    preco: Number(produto.preco || 0),
    imagem: produto.imagem || "",
    fotos: Array.isArray(produto.fotos)?produto.fotos.slice(0,5):[],
    atributos: Object.fromEntries(["aroma","peso","tamanho","embalagem","tipo","quantidadeMinima","itens","personalizacao","composicao","tempoQueima"].filter(k=>produto.atributos?.[k]!=null).map(k=>[k,produto.atributos[k]])),
    estoque: Math.max(0, Number(produto.estoque || 0)),
    embalagemFrete: produto.embalagemFrete || null,
    destaque: produto.destaque === true,
    ativo: produto.ativo !== false,
    updatedAt: produto.updatedAt || serverTimestamp()
  };
}

// Copia os produtos existentes para a vitrine, sem dados internos.
async function sincronizarCatalogoPublico() {
  const snapshot = await getDocs(collection(db, "itpinkclub_produtos"));
  for (let inicio = 0; inicio < snapshot.docs.length; inicio += 450) {
    const lote = writeBatch(db);
    snapshot.docs.slice(inicio, inicio + 450).forEach(registro => {
      lote.set(doc(db, "itpinkclub_catalogo", registro.id), dadosPublicos(registro.data()));
    });
    await lote.commit();
  }
}

function ouvirProdutos() {
  cancelarProdutos?.();
  cancelarProdutos = onSnapshot(collection(db, "itpinkclub_produtos"), snapshot => {
    produtosAtuais = snapshot.docs.map(reg => ({ id: reg.id, ...reg.data() })).sort((a,b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"));
    atualizarResumo(produtosAtuais); renderizarLista();
  }, () => { lista.innerHTML = '<p class="mensagem erro">Não foi possível carregar os produtos. Verifique a conexão e as permissões do Firebase.</p>'; });
}
function editar(p) {
  if (!p) return;
  $("#id-produto").value = p.id; $("#nome").value = p.nome || "";
  const categoriaAntiga = ({ infantil: "velas", ballet: "sabonetes", casa: "sais-banho", outros: "kits-corporativos" })[p.categoria] || p.categoria;
  $("#categoria").value = CATEGORIAS[categoriaAntiga] ? categoriaAntiga : "velas";
  $("#sku").value = p.sku || ""; $("#preco").value = p.preco ?? ""; $("#custo").value = p.custo ?? "";
  $("#estoque").value = p.estoque ?? 0; $("#estoque-minimo").value = p.estoqueMinimo ?? 3; $("#descricao").value = p.descricao || "";
  const pacote = p.embalagemFrete || {};
  $("#frete-peso").value = pacote.weight ?? "";
  $("#frete-altura").value = pacote.height ?? "";
  $("#frete-largura").value = pacote.width ?? "";
  $("#frete-comprimento").value = pacote.length ?? "";
  const a = p.atributos || {};
  $("#aroma").value = a.aroma || ""; $("#peso").value = a.peso || ""; $("#tamanho").value = a.tamanho || "";
  $("#composicao").value=a.composicao||"";$("#tempo-queima").value=a.tempoQueima||"";
  $("#embalagem").value = a.embalagem || ""; $("#tipo").value = a.tipo || ""; $("#quantidade-minima").value = a.quantidadeMinima || "";
  $("#itens").value = a.itens || ""; $("#personalizacao").value = a.personalizacao || "";
  $("#destaque").checked = p.destaque === true; $("#ativo").checked = p.ativo !== false;
  $("#imagem-atual").textContent = p.imagem ? "A foto atual será mantida se você não selecionar outra." : "Nenhuma foto cadastrada.";
  $("#fotos-adicionais").value="";$("#substituir-fotos").checked=false;
  $("#fotos-atuais").textContent=(Array.isArray(p.fotos)?p.fotos.length:0)+" foto(s) adicional(is) cadastrada(s).";
  $("#form-titulo").textContent = "Editar produto"; $("#cancelar").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function excluir(id) {
  if (!window.confirm("Excluir este produto permanentemente?")) return;
  try {
    const lote = writeBatch(db);
    lote.delete(doc(db, "itpinkclub_produtos", id));
    lote.delete(doc(db, "itpinkclub_catalogo", id));
    await lote.commit();
  } catch { window.alert("Não foi possível excluir. Verifique as permissões do Firebase."); }
}
formLogin.addEventListener("submit", async e => {
  e.preventDefault(); mostrarMensagem("#erro-login", "");
  try { await signInWithEmailAndPassword(auth, $("#email").value.trim(), $("#senha").value); }
  catch { mostrarMensagem("#erro-login", "E-mail ou senha inválidos.", true); }
});
form.addEventListener("submit", async e => {
  e.preventDefault(); const botao = $("#salvar"); botao.disabled = true; mostrarMensagem("#mensagem-form", "Salvando produto...");
  try {
    const id = $("#id-produto").value, arquivo = $("#imagem").files[0];
    const preco = numero("#preco"), custo = $("#custo").value === "" ? null : numero("#custo");
    const estoque = numero("#estoque"), estoqueMinimo = $("#estoque-minimo").value === "" ? 3 : numero("#estoque-minimo");
    if (!Number.isFinite(preco) || preco <= 0) throw new Error("Informe um preço de venda maior que zero.");
    if (custo !== null && (!Number.isFinite(custo) || custo < 0)) throw new Error("Confira o custo informado.");
    if (![estoque, estoqueMinimo].every(n => Number.isInteger(n) && n >= 0)) throw new Error("Estoque e alerta devem ser números inteiros iguais ou maiores que zero.");
    const previous=produtosAtuais.find(p=>p.id===id);
    const existing=$("#substituir-fotos").checked?[]:(Array.isArray(previous?.fotos)?previous.fotos:[]);
    const additional=Array.from($("#fotos-adicionais").files);
    if(existing.length+additional.length>5)throw new Error("Limite de 5 fotos adicionais. Marque substituir para trocar as atuais.");
    const imagem = await enviarImagem(arquivo);
    const fotos=[...existing];
    for(const file of additional)fotos.push(await enviarImagem(file));
    const camposFrete = { weight: "#frete-peso", height: "#frete-altura", width: "#frete-largura", length: "#frete-comprimento" };
    const preenchidos = Object.values(camposFrete).filter(id => $(id).value !== "");
    if (preenchidos.length && preenchidos.length !== 4) throw new Error("Preencha todas as quatro medidas de envio ou deixe todas em branco.");
    const embalagemFrete = preenchidos.length ? Object.fromEntries(Object.entries(camposFrete).map(([key,id]) => [key, Number($(id).value)])) : null;
    if (embalagemFrete && Object.values(embalagemFrete).some(n => !Number.isFinite(n) || n <= 0)) throw new Error("As medidas de envio devem ser positivas.");
    const dados = {
      embalagemFrete,
      fotos,
      nome: valorTexto("#nome"), categoria: $("#categoria").value, sku: valorTexto("#sku"),
      descricao: valorTexto("#descricao"), preco, custo, estoque, estoqueMinimo,
      atributos: {
        aroma: valorTexto("#aroma"), peso: valorTexto("#peso"), tamanho: valorTexto("#tamanho"), composicao: valorTexto("#composicao"), tempoQueima: valorTexto("#tempo-queima"),
        embalagem: valorTexto("#embalagem"), tipo: valorTexto("#tipo"),
        quantidadeMinima: $("#quantidade-minima").value ? Math.max(1, numero("#quantidade-minima")) : null,
        itens: valorTexto("#itens"), personalizacao: valorTexto("#personalizacao")
      },
      destaque: $("#destaque").checked, ativo: $("#ativo").checked, updatedAt: serverTimestamp()
    };
    dados.imagem = imagem || produtosAtuais.find(p => p.id === id)?.imagem || "";
    if (!id) dados.createdAt = serverTimestamp();
    const produtoRef = id ? doc(db, "itpinkclub_produtos", id) : doc(collection(db, "itpinkclub_produtos"));
    const lote = writeBatch(db);
    lote.set(produtoRef, dados, { merge: true });
    lote.set(doc(db, "itpinkclub_catalogo", produtoRef.id), dadosPublicos(dados), { merge: true });
    await lote.commit();
    limparFormulario(); mostrarMensagem("#mensagem-form", "Produto salvo com sucesso.");
  } catch (erro) { mostrarMensagem("#mensagem-form", erro.message || "Não foi possível salvar o produto.", true); }
  finally { botao.disabled = false; }
});
$("#filtro-produtos").addEventListener("input", renderizarLista);
$("#cancelar").addEventListener("click", limparFormulario);
$("#sair").addEventListener("click", () => signOut(auth));
onAuthStateChanged(auth, usuario => {
  const autorizado = usuario?.uid === ADMIN_UID;
  login.hidden = autorizado;
  painel.hidden = !autorizado;
  if (autorizado) {
    mostrarMensagem("#erro-login", "");
    sincronizarCatalogoPublico()
      .then(ouvirProdutos)
      .catch(() => mostrarMensagem("#erro-login", "Não foi possível sincronizar a vitrine pública. Verifique as permissões do Firebase.", true));
  } else {
    cancelarProdutos?.(); cancelarProdutos = null; produtosAtuais = [];
    limparFormulario();
    if (usuario) {
      mostrarMensagem("#erro-login", "Esta conta não tem permissão para acessar o painel.", true);
      signOut(auth);
    }
  }
});
