(() => {
  "use strict";
  const root=document.documentElement;
  if(!root.classList.contains("ipc-experience"))return;
  const params=new URLSearchParams(location.search);
  const detail=["produto","previa","categoria"].some(k=>params.has(k));
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  const fine=matchMedia("(hover: hover) and (pointer: fine)");
  const hero=document.querySelector(".ipc-pure-hero");
  const home=document.querySelector(".ipc-x-home");
  let previewMotion= !motion.matches;
  const syncMotion=()=>{
    if(hero&&!detail)previewMotion=!hero.classList.contains("is-paused");
    root.classList.toggle("ipc-experience-motion-paused",!previewMotion);
    root.classList.toggle("ipc-experience-motion-on",previewMotion);
  };
  hero?.querySelector(".ipc-pure-motion-toggle")?.addEventListener("click",syncMotion);
  motion.addEventListener?.("change",e=>{if(e.matches){previewMotion=false;root.classList.add("ipc-experience-motion-paused");root.classList.remove("ipc-experience-motion-on")}else syncMotion()});
  syncMotion();
  const anchorPreview=(a)=>{
    if(!a||!a.getAttribute)return;
    const raw=a.getAttribute("href");if(!raw||raw.startsWith("#")||a.target==="_blank")return;
    let u;try{u=new URL(raw,location.href)}catch{return}
    if(u.origin!==location.origin||u.pathname!==location.pathname||u.searchParams.has("banner")||u.searchParams.has("conta"))return;
    const recognized=["produto","previa","categoria"].some(k=>u.searchParams.has(k))||(!u.search&&!!u.hash);
    if(recognized){u.searchParams.set("banner","pure3d");a.href=u.pathname+u.search+u.hash;}
  };
  const updateAnchors=(node)=>{
    if(node.nodeType!==1)return;
    if(node.matches("a[href]"))anchorPreview(node);
    node.querySelectorAll("a[href]").forEach(anchorPreview);
  };
  document.querySelectorAll("a[href]").forEach(anchorPreview);
  document.addEventListener("click",e=>anchorPreview(e.target.closest?.("a[href]")),true);
  if(home&&!detail){
    home.hidden=false;
    const scentData={"vanilla-comfort":["Baunilha","Vanilla Comfort"],"lavender-calm":["Lavanda","Lavender Calm"],"berry-love":["Frutas vermelhas","Berry Love"],"honey-dreams":["Mel","Honey Dreams"],"cinnamon-soul":["Canela","Cinnamon Soul"]};
    const buttons=[...home.querySelectorAll("[data-scent]")],result=home.querySelector(".ipc-x-scent-result");
    buttons.forEach(b=>b.addEventListener("click",()=>{const key=b.dataset.scent,info=scentData[key];if(!info)return;buttons.forEach(x=>x.setAttribute("aria-pressed",String(x===b)));result.querySelector("span").textContent=info[0];result.querySelector("strong").textContent=info[1];result.querySelector("a").href="?previa="+encodeURIComponent(key)+"&banner=pure3d"}));
    const unbox=home.querySelector(".ipc-x-unbox"),toggle=home.querySelector(".ipc-x-unbox-toggle");
    let open=false,manual=false;
    function setBox(state){open=state;unbox.classList.toggle("is-open",open);toggle.setAttribute("aria-pressed",String(open));toggle.textContent=open?"Fechar o presente":"Abrir o presente";unbox.querySelector(".ipc-x-closed").setAttribute("aria-hidden",String(open));unbox.querySelector(".ipc-x-open").setAttribute("aria-hidden",String(!open))}
    toggle.addEventListener("click",()=>{manual=true;setBox(!open)});
    if("IntersectionObserver" in window){
      const reveals=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){if(previewMotion)entry.target.classList.add("is-seen");reveals.unobserve(entry.target)}}),{threshold:.12});
      home.querySelectorAll(".ipc-x-reveal").forEach(el=>reveals.observe(el));
      const unboxObserver=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){unboxObserver.unobserve(unbox);if(previewMotion&&!manual){setTimeout(()=>{if(!manual&&previewMotion)setBox(true)},700)}}}),{threshold:.65});unboxObserver.observe(unbox);
    }
  }
  function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
  function decorateProduct(){
    if(!params.has("produto")&&!params.has("previa"))return;
    const page=document.getElementById("ipc-product-page"),gallery=page?.querySelector(".ipc-product-gallery"),photo=gallery?.querySelector(".ipc-detail-photo"),info=page?.querySelector(".ipc-detail-info");
    if(!gallery||!photo||!info||gallery.dataset.experienceDecorated)return;
    gallery.dataset.experienceDecorated="true";
    photo.addEventListener("pointermove", e=>{if(!fine.matches||!previewMotion)return;const r=photo.getBoundingClientRect();photo.style.setProperty("--ipc-photo-rx",((.5-(e.clientY-r.top)/r.height)*9)+"deg");photo.style.setProperty("--ipc-photo-ry",(((e.clientX-r.left)/r.width-.5)*9)+"deg");photo.style.setProperty("--ipc-photo-scale","1.045")});
    photo.addEventListener("pointerleave",()=>["--ipc-photo-rx","--ipc-photo-ry","--ipc-photo-scale"].forEach(k=>photo.style.removeProperty(k)));
    const aroma=info.querySelector(".ipc-detail-aroma");
    if(aroma){const note=aroma.textContent.replace(/^Fragrância:\s*/i,"").trim(), lower=note.toLocaleLowerCase("pt-BR");const panel=el("div","ipc-x-note");panel.style.setProperty("--note-tint",/lavanda/.test(lower)?"#c7b5d9":/frutas|berry/.test(lower)?"#d88a9d":/canela/.test(lower)?"#bf805b":/mel/.test(lower)?"#dfb86e":"#e9d7b8");if(/baunilha|vanilla/.test(lower)){const flower=el("img","");flower.src="images/pure-vanilla-orchid.webp";flower.alt="";flower.width=48;flower.height=48;panel.append(flower)}else{const swatch=el("span","ipc-x-note-swatch");swatch.setAttribute("aria-hidden","true");panel.append(swatch)}const copy=el("div","");copy.append(el("small","","NOTA OLFATIVA"),el("strong","",note));panel.append(copy);aroma.after(panel)}
    const kicker=info.querySelector(".ipc-detail-kicker")?.textContent||"";
    if(!/vela/i.test(kicker)&&!params.has("previa"))return;
    const studio=el("details","ipc-x-studio"),summary=el("summary","","Explore uma vela em 360°");
    studio.append(summary,el("p","","Modelo 3D ilustrativo da coleção Pure, não uma reprodução exata do produto selecionado. As fotos acima mostram as imagens disponíveis no catálogo."));
    const frame=el("div","ipc-x-model-frame");frame.setAttribute("aria-hidden","true");
    const model=el("div","ipc-x-model");
    for(let i=0;i<24;i++){for(const cls of ["ipc-x-model-face","ipc-x-model-face lid"]){const face=el("span",cls);face.style.setProperty("--a",(i*15)+"deg");model.append(face)}}
    const cap=el("span","ipc-x-model-cap"),bottom=el("span","ipc-x-model-bottom"),label=el("span","ipc-x-model-label","It Pink Club");label.append(el("small","","Velas Aromáticas"));model.append(cap,bottom,label);frame.append(model);
    const control=el("label","","Girar modelo · "),range=el("input"),value=el("span","","0°");
    range.type="range";range.min="0";range.max="360";range.step="1";range.value="0";range.setAttribute("aria-label","Ângulo do modelo 3D da vela");range.setAttribute("aria-valuetext","0 graus");
    range.addEventListener("input",()=>{model.style.setProperty("--angle",range.value+"deg");value.textContent=range.value+"°";range.setAttribute("aria-valuetext",range.value+" graus")});
    control.append(value,range);studio.append(frame,control);gallery.append(studio);
  }
  const main=document.getElementById("conteudo");
  if(main){const observer=new MutationObserver(records=>{for(const record of records){if(record.type==="attributes"){anchorPreview(record.target);continue}record.addedNodes.forEach(updateAnchors)}decorateProduct()});
    observer.observe(main,{childList:true,subtree:true,attributes:true,attributeFilter:["href"]});decorateProduct();
  }
})();
