import { auth, db } from "./firebase.js";
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const ADMIN_EMAIL = "itpinkclub@gmail.com";
const CLOUDINARY = Object.freeze({ cloudName: "emyi9k2e", uploadPreset: "itpinkclub" });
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
  if (arquivo.size > 8 * 1024 * 1024) throw new Error("A imagem deve ter no máximo 8 MB.");
  const dados = new FormData(); dados.append("file", arquivo); dados.append("upload_preset", CLOUDINARY.uploadPreset); dados.append("folder", "it-pink-club");
  const resposta = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY.cloudName}/image/upload`, { method: "POST", body: dados });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok || !corpo.secure_url) throw new Error(corpo.error?.message || "Não foi possível enviar a imagem.");
  return corpo.secure_url;
}
function limparFormulario() {
  form.reset(); $("#id-produto").value = ""; $("#ativo").checked = true; $("#estoque").value = "0"; $("#estoque-minimo").value = "3";
  $("#form-titulo").textContent = "Cadastrar produto"; $("#imagem-atual").textContent = "Envie uma foto nítida do produto (máximo 8 MB).";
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
  const a = p.atributos || {};
  $("#aroma").value = a.aroma || ""; $("#peso").value = a.peso || ""; $("#tamanho").value = a.tamanho || "";
  $("#embalagem").value = a.embalagem || ""; $("#tipo").value = a.tipo || ""; $("#quantidade-minima").value = a.quantidadeMinima || "";
  $("#itens").value = a.itens || ""; $("#personalizacao").value = a.personalizacao || "";
  $("#destaque").checked = p.destaque === true; $("#ativo").checked = p.ativo !== false;
  $("#imagem-atual").textContent = p.imagem ? "A foto atual será mantida se você não selecionar outra." : "Nenhuma foto cadastrada.";
  $("#form-titulo").textContent = "Editar produto"; $("#cancelar").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function excluir(id) {
  if (!window.confirm("Excluir este produto permanentemente?")) return;
  try { await deleteDoc(doc(db, "itpinkclub_produtos", id)); }
  catch { window.alert("Não foi possível excluir. Verifique as permissões do Firebase."); }
}
formLogin.addEventListener("submit", async e => {
  e.preventDefault(); mostrarMensagem("#erro-login", "");
  const email = $("#email").value.trim().toLowerCase();
  if (email !== ADMIN_EMAIL) { mostrarMensagem("#erro-login", "Esta conta não tem acesso ao painel.", true); return; }
  try { await signInWithEmailAndPassword(auth, email, $("#senha").value); }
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
    const imagem = await enviarImagem(arquivo);
    const dados = {
      nome: valorTexto("#nome"), categoria: $("#categoria").value, sku: valorTexto("#sku"),
      descricao: valorTexto("#descricao"), preco, custo, estoque, estoqueMinimo,
      atributos: {
        aroma: valorTexto("#aroma"), peso: valorTexto("#peso"), tamanho: valorTexto("#tamanho"),
        embalagem: valorTexto("#embalagem"), tipo: valorTexto("#tipo"),
        quantidadeMinima: $("#quantidade-minima").value ? Math.max(1, numero("#quantidade-minima")) : null,
        itens: valorTexto("#itens"), personalizacao: valorTexto("#personalizacao")
      },
      destaque: $("#destaque").checked, ativo: $("#ativo").checked, updatedAt: serverTimestamp()
    };
    if (imagem) dados.imagem = imagem;
    if (id) await updateDoc(doc(db, "itpinkclub_produtos", id), dados);
    else await addDoc(collection(db, "itpinkclub_produtos"), { ...dados, imagem: imagem || "", createdAt: serverTimestamp() });
    limparFormulario(); mostrarMensagem("#mensagem-form", "Produto salvo com sucesso.");
  } catch (erro) { mostrarMensagem("#mensagem-form", erro.message || "Não foi possível salvar o produto.", true); }
  finally { botao.disabled = false; }
});
$("#filtro-produtos").addEventListener("input", renderizarLista);
$("#cancelar").addEventListener("click", limparFormulario);
$("#sair").addEventListener("click", () => signOut(auth));
onAuthStateChanged(auth, usuario => {
  const autorizado = Boolean(usuario && usuario.email?.toLowerCase() === ADMIN_EMAIL);
  login.hidden = autorizado; painel.hidden = !autorizado;
  if (autorizado) ouvirProdutos();
  else {
    cancelarProdutos?.(); cancelarProdutos = null; produtosAtuais = []; limparFormulario();
    if (usuario) signOut(auth);
  }
});
