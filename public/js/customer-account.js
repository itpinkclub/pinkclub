import { customerAuth as auth } from "./firebase.js?v=conta-31";
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, updateProfile, signOut, browserSessionPersistence, setPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
// Localize Firebase verification and password recovery emails for the storefront.
auth.languageCode = "pt-BR";
// GitHub Pages is static. Keep the original Firebase sender there and when the preview sender is not configured.
async function requestAuthEmail(action, accountOrEmail){
  const fallback=()=>action==="verify"?sendEmailVerification(accountOrEmail):sendPasswordResetEmail(auth,accountOrEmail);
  if(location.hostname==="itpinkclub.github.io")return fallback();
  const headers={"Content-Type":"application/json"};
  const payload={action};
  if(action==="verify")headers.Authorization="Bearer "+await accountOrEmail.getIdToken();else payload.email=accountOrEmail;
  const response=await fetch("/api/account/auth-email",{method:"POST",headers,body:JSON.stringify(payload)});
  const data=await response.json().catch(()=>({}));
  if(response.status===503&&data.code==="CUSTOM_EMAIL_NOT_CONFIGURED")return fallback();
  if(!response.ok||!data.accepted)throw new Error(data.error||"Não foi possível enviar o e-mail.");
}
const $=id=>document.getElementById(id);
const dialog=$("ipc-account-dialog"), form=$("ipc-account-form"), status=$("ipc-account-status"), guest=$("ipc-account-guest"), member=$("ipc-account-member");
const opener=$("ipc-account-open"), reset=$("ipc-account-reset"), submit=form.querySelector('[type="submit"]'), verify=$("ipc-account-verify"), logout=$("ipc-account-signout");
let mode="login", busy=false, user=null, ready=false;
const say=message=>{status.textContent=message;};
function setBusy(value){busy=value;for(const button of dialog.querySelectorAll("button:not(.ipc-account-close)"))button.disabled=value;}
function setMode(next){
  mode=next;
  for(const btn of dialog.querySelectorAll("[data-account-mode]"))btn.setAttribute("aria-pressed",String(btn.dataset.accountMode===mode));
  const signup=mode==="signup", recovering=mode==="reset";
  $("ipc-account-name-label").hidden=!signup;form.elements.namedItem("name").required=signup;
  $("ipc-account-password-label").hidden=recovering;form.elements.namedItem("password").required=!recovering;form.elements.namedItem("password").disabled=recovering;
  form.elements.namedItem("password").autocomplete=signup?"new-password":"current-password";
  form.elements.namedItem("password").value="";
  submit.textContent=signup?"Criar minha conta":recovering?"Enviar link de recuperação":"Entrar";
  reset.textContent=recovering?"Voltar para entrar":"Esqueci minha senha";
  say("");
}
function render(){
  guest.hidden=!ready||!!user;member.hidden=!ready||!user;
  opener.setAttribute("aria-label",user?"Minha conta — conectada":"Minha conta It Pink Club");
  if(!ready)return;
  if(user){
    $("ipc-account-greeting").textContent=user.displayName?"Olá, "+user.displayName+"!":"Olá! ♡";
    $("ipc-account-email").textContent=user.email||"";
    $("ipc-account-verification").textContent=user.emailVerified?"E-mail verificado.":"Verifique seu e-mail para confirmar sua conta.";
    verify.hidden=!!user.emailVerified;
  }
}
function open(){if(!dialog.open)dialog.showModal();if(!ready)say("Carregando sua conta...");else say("");render();}


dialog.addEventListener("click",e=>{if(e.target===dialog)dialog.close();});
dialog.addEventListener("close",()=>{form.elements.namedItem("password").value="";if(new URLSearchParams(location.search).has("conta")){const url=new URL(location.href);url.searchParams.delete("conta");history.replaceState(null,"",url);}});
for(const btn of dialog.querySelectorAll("[data-account-mode]"))btn.addEventListener("click",()=>{if(!busy)setMode(btn.dataset.accountMode);});
reset.addEventListener("click",()=>{if(!busy)setMode(mode==="reset"?"login":"reset");});
function errorMessage(e){
  switch(e?.code){
    case "auth/email-already-in-use":return "Não foi possível criar a conta. Tente entrar ou recuperar sua senha.";
    case "auth/invalid-credential":case "auth/wrong-password":case "auth/user-not-found":return "E-mail ou senha inválidos.";
    case "auth/weak-password":return "Escolha uma senha mais forte.";
    case "auth/invalid-email":return "Confira o e-mail informado.";
    case "auth/too-many-requests":return "Muitas tentativas. Tente novamente mais tarde.";
    case "auth/unauthorized-domain":return "Este endereço de testes ainda precisa ser autorizado no Firebase.";
    case "auth/operation-not-allowed":return "O acesso por e-mail precisa ser habilitado no Firebase.";
    default:return e?.message && !e?.code ? e.message : "Não foi possível concluir a operação. Tente novamente.";
  }
}
form.addEventListener("submit",async e=>{
  e.preventDefault();if(busy||!ready)return;
  const email=form.elements.namedItem("email").value.trim(),password=form.elements.namedItem("password").value,name=form.elements.namedItem("name").value.trim();
  setBusy(true);say("Processando...");
  try{
    if(mode==="reset"){try{await requestAuthEmail("reset",email);}catch(e){if(e.code!=="auth/user-not-found")throw e;}say("Se existir uma conta para esse e-mail, você receberá instruções para recuperar a senha.");}
    else if(mode==="signup"){
      const result=await createUserWithEmailAndPassword(auth,email,password);
      try{if(name)await updateProfile(result.user,{displayName:name});}catch{}
      user=result.user;render();
      try{await requestAuthEmail("verify",result.user);say("Conta criada! Confira sua caixa de entrada para verificar o e-mail.");}catch{say("Conta criada. Use o botão de verificação para tentar enviar o e-mail novamente.");}
    }else{await signInWithEmailAndPassword(auth,email,password);say("Você entrou na sua conta.");}
  }catch(e){say(errorMessage(e));}finally{form.elements.namedItem("password").value="";setBusy(false);}
});
verify.addEventListener("click",async()=>{if(!user||busy)return;setBusy(true);try{await requestAuthEmail("verify",user);say("E-mail de verificação enviado. Confira sua caixa de entrada.");}catch(e){say(errorMessage(e));}finally{setBusy(false);}});
logout.addEventListener("click",async()=>{if(busy)return;setBusy(true);try{await signOut(auth);form.reset();setMode("login");say("Você saiu da conta.");}catch(e){say(errorMessage(e));}finally{setBusy(false);}});
setMode("login");
say("Carregando sua conta...");
try{
  await setPersistence(auth,browserSessionPersistence);
  onAuthStateChanged(auth,current=>{user=current;ready=true;if(status.textContent==="Carregando sua conta...")say("");render();},()=>say("Não foi possível carregar a conta."));
}catch{say("Não foi possível iniciar a sessão neste navegador.");}

