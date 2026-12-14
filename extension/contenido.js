// ARGENCARGO CRM sobre WhatsApp Web.
// Mira qué chat está abierto (teléfono o nombre) y muestra al costado la ficha del CRM. Encima del
// chat dibuja una tira con las operaciones en curso y, arriba de la caja de texto, respuestas rápidas
// que ESCRIBEN el texto en la caja: el envío es siempre a mano. No lee ni guarda mensajes.
// Todo lo que dibuja va en elementos propios, fuera del árbol de WhatsApp, para no romperle nada.
(() => {
  if (window.top !== window || document.getElementById("ac-panel")) return;
  const CRM = "https://www.argencargo.com.ar";
  const EXT = chrome.runtime.getURL("").replace(/\/$/, "");
  const html = document.documentElement;
  const crear = (tag, props = {}, hijos = []) => { const e = document.createElement(tag); Object.assign(e, props); for (const h of hijos) e.append(h); return e; };

  // ── Lo que se dibuja ──
  const marco = crear("iframe", { title: "ARGENCARGO | CRM", src: chrome.runtime.getURL("panel.html") });
  const btnDiag = crear("button", { type: "button", textContent: "Diagnóstico", hidden: true });
  const btnCerrar = crear("button", { type: "button", className: "ac-x", textContent: "✕" });
  btnCerrar.setAttribute("aria-label", "Cerrar el panel del CRM");
  const panel = crear("div", { id: "ac-panel" }, [crear("div", { className: "ac-cab" }, [crear("span", { className: "ac-marca" }, [crear("img", { className: "ac-iso", src: chrome.runtime.getURL("logo-iso.png"), alt: "" }), crear("img", { className: "ac-txt", src: chrome.runtime.getURL("logo-texto.png"), alt: "ARGENCARGO" }), crear("span", { className: "ac-crm", textContent: "CRM" })]), crear("span", { className: "ac-ver", textContent: chrome.runtime.getManifest().version }), crear("span", { className: "ac-esp" }), btnDiag, btnCerrar]), marco]);
  const tab = crear("button", { id: "ac-tab", type: "button", textContent: "CRM" });
  const tira = crear("div", { id: "ac-tira" });
  const rapidas = crear("div", { id: "ac-rapidas" });
  // Etiqueta al lado del nombre del chat (condición fiscal del cliente).
  const tag = crear("div", { id: "ac-tag" });
  document.body.append(panel, tab, tira, rapidas, tag);

  let origenes = [CRM];
  const abrir = (si) => { html.classList.toggle("ac-abierto", si); try { chrome.storage.local.set({ abierto: si }); } catch {} ubicar(); };
  btnCerrar.addEventListener("click", () => abrir(false));
  tab.addEventListener("click", () => abrir(true));
  try {
    chrome.storage.local.get(["abierto", "base"], (r) => {
      html.classList.toggle("ac-abierto", r?.abierto !== false);
      if (typeof r?.base === "string" && /^https?:\/\/[^/]+$/.test(r.base)) origenes = [CRM, r.base];
    });
  } catch { html.classList.add("ac-abierto"); }

  // ── Qué chat está abierto ──
  const RE_ID = /^(?:true|false)_([^_@]+)@(c\.us|lid|g\.us|newsletter|broadcast)_/;
  const pareceTel = (s) => /^\+?[\d\s\-().]{8,24}$/.test(s) && s.replace(/\D/g, "").length >= 10;
  const leerPantalla = () => {
    const main = document.querySelector("#main");
    if (!main) return null;
    const r = { tel: null, lid: null, nombre: null, grupo: false };
    const cab = main.querySelector("header");
    const t = cab && (cab.querySelector('span[dir="auto"]') || cab.querySelector("[title]"));
    const nombre = t ? (t.getAttribute("title") || t.textContent || "").trim().slice(0, 80) : "";
    if (nombre && pareceTel(nombre)) r.tel = nombre.replace(/\D/g, ""); else r.nombre = nombre || null;
    for (const n of main.querySelectorAll("[data-id]")) {
      const m = RE_ID.exec(n.getAttribute("data-id") || "");
      if (!m) continue;
      if (m[2] === "c.us") { if (/^\d{8,15}$/.test(m[1])) r.tel = m[1]; } else if (m[2] === "lid") r.lid = m[1]; else r.grupo = true;
      break;
    }
    return r;
  };
  // Lo que sabe la página (pagina.js), para los chats que no muestran el teléfono.
  const pedirActivo = () => new Promise((ok) => {
    let listo = false;
    const fin = (v) => { if (listo) return; listo = true; document.removeEventListener("ac-crm-activo", oir); ok(v); };
    const oir = (e) => { try { fin(JSON.parse(e.detail)); } catch { fin(null); } };
    document.addEventListener("ac-crm-activo", oir);
    document.dispatchEvent(new CustomEvent("ac-crm-pedir"));
    setTimeout(() => fin(null), 200);
  });

  let turno = 0, ultima = null, actual = { ac: "chat", id: 0, chat: null }, ultimoActivo = null, revisando = false, pendiente = false;
  // Hasta que la página puente avisa que cargó, el marco todavía es una página en blanco de WhatsApp:
  // mandarle algo ahí deja un error en chrome://extensions (27/11/2026, al instalarla en otra compu
  // con WhatsApp Web sin vincular). Recién se le habla cuando el puente dijo "puente".
  let puenteListo = false;
  const enviar = () => { if (!puenteListo) return; try { marco.contentWindow?.postMessage(actual, EXT); } catch {} };
  const revisar = async () => {
    if (revisando) { pendiente = true; return; }
    revisando = true;
    try {
      const p = leerPantalla();
      let chat = null;
      if (p) {
        const a = await pedirActivo();
        ultimoActivo = a;
        chat = { ...p };
        if (a && !a.e) {
          if (a.grupo) chat.grupo = true;
          if (!chat.tel && a.tel) chat.tel = a.tel;
          if (!chat.lid && a.lid) chat.lid = a.lid;
          if (!chat.nombre && a.nombre) chat.nombre = a.nombre;
        }
      }
      const clave = chat ? JSON.stringify([chat.tel, chat.lid, chat.nombre, chat.grupo]) : "";
      if (clave !== ultima) {
        ultima = clave; turno += 1; actual = { ac: "chat", id: turno, chat };
        finAccion();
        pintarTira(null); pintarRapidas([]); pintarTag(null);
        btnDiag.hidden = !(chat && !chat.grupo && !chat.tel);
        enviar();
      }
    } finally { revisando = false; if (pendiente) { pendiente = false; programar(); } }
  };
  let reloj = null;
  const programar = () => { clearTimeout(reloj); reloj = setTimeout(revisar, 250); };
  new MutationObserver(programar).observe(document.body, { childList: true, subtree: true });
  setInterval(revisar, 2000);

  // ── Tira y respuestas rápidas ──
  let hayTira = false, hayRapidas = false, hayTag = false;
  function pintarTag(t) {
    hayTag = !!(t && t.txt);
    tag.textContent = hayTag ? String(t.txt).slice(0, 30) : "";
    const c = hayTag && /^#[0-9a-fA-F]{6}$/.test(String(t.c || "")) ? t.c : "#b6c2d4";
    Object.assign(tag.style, { color: c, borderColor: `${c}88`, background: `${c}22` });
    ubicar();
  }
  function pintarTira(t) {
    tira.replaceChildren();
    // Un ítem con enlace (la cotización) se abre en el sistema, en otra pestaña. Solo enlaces a argencargo.com.ar.
    if (t?.items?.length) for (const it of t.items.slice(0, 4)) {
      const hijos = [crear("b", { textContent: String(it.b || "") }), " ", crear("span", { className: "ac-ok", textContent: String(it.ok || "") }), it.t ? ` · ${it.t}` : ""];
      const u = /^https:\/\/www\.argencargo\.com\.ar\//.test(String(it.u || "")) ? String(it.u) : "";
      tira.append(u ? crear("a", { href: u, target: "_blank", rel: "noopener" }, hijos) : crear("span", {}, hijos));
    }
    else if (t?.txt) tira.append(crear("span", { textContent: String(t.txt) }));
    if (t?.der) tira.append(crear("span", { className: "ac-der", textContent: String(t.der) }));
    hayTira = tira.childNodes.length > 0;
    ubicar();
  }
  // Una acción que resuelve el CRM (¿Qué responder?): se le avisa al panel y él manda el texto para
  // escribir. Mientras tanto el botón queda en "Pensando…". Una sola a la vez.
  let listaRapidas = [], accion = null, relojAccion = null;
  function finAccion() { clearTimeout(relojAccion); accion = null; }
  function pedirAccion(a) {
    if (accion || !puenteListo) return;
    accion = { a, turno };
    try { marco.contentWindow?.postMessage({ ac: "accion", id: turno, a }, EXT); } catch {}
    relojAccion = setTimeout(() => { if (!accion) return; finAccion(); pintarRapidas(listaRapidas); avisar("No hubo respuesta. Probá de nuevo."); }, 75000);
    pintarRapidas(listaRapidas);
  }
  function pintarRapidas(lista) {
    listaRapidas = Array.isArray(lista) ? lista : [];
    rapidas.replaceChildren();
    for (const r of listaRapidas.slice(0, 16)) {
      if (!r?.l) continue;
      if (/^[a-z_]{2,24}$/.test(String(r.a || ""))) {
        const espera = accion && accion.a === r.a && accion.turno === turno;
        const b = crear("button", { type: "button", className: `ac-accion${espera ? " ac-espera" : ""}`, textContent: espera ? "Pensando…" : String(r.l) });
        b.disabled = !!accion;
        b.addEventListener("click", () => pedirAccion(String(r.a)));
        rapidas.append(b);
        continue;
      }
      // Con dirección en vez de texto es una acción (Generar cotización): abre el sistema en otra pestaña.
      const u = /^https:\/\/www\.argencargo\.com\.ar\//.test(String(r.u || "")) ? String(r.u) : "";
      if (u) { rapidas.append(crear("a", { className: "ac-accion", href: u, target: "_blank", rel: "noopener", textContent: String(r.l) })); continue; }
      if (!r.t) continue;
      const b = crear("button", { type: "button", textContent: String(r.l) });
      b.addEventListener("click", () => escribir(String(r.t)));
      rapidas.append(b);
    }
    hayRapidas = rapidas.childNodes.length > 0;
    ubicar();
  }
  // "Añadir a la lista" (WhatsApp Business) ocupa el lugar de la etiqueta: se esconde. Se busca por el
  // texto y se sube hasta la pastilla entera (el botón más su flechita), sin llegar a los otros botones.
  const RE_LISTA = /^(añadir a la lista|agregar a la lista|add to list)$/i;
  const botones = (el) => el.querySelectorAll('button, [role="button"]');
  function esconderLista(cab) {
    if (cab.querySelector("[data-ac-oculto]")) return;
    for (const el of cab.querySelectorAll("span, div, button")) {
      if (el.children.length > 2) continue;
      const txt = (el.textContent || "").trim();
      if (!RE_LISTA.test(txt)) continue;
      let n = el;
      for (let p = n.parentElement; p && p !== cab; p = n.parentElement) {
        if ((p.textContent || "").trim() !== txt) break;
        const anchoN = n.getBoundingClientRect().width, anchoP = p.getBoundingClientRect().width;
        const extra = botones(p).length - botones(n).length - (n.matches('button, [role="button"]') ? 1 : 0);
        if (extra > 1 || anchoP > anchoN + 70 || anchoP > 340) break;
        n = p;
      }
      n.setAttribute("data-ac-oculto", "1");
      return;
    }
  }
  // ¿Algo de WhatsApp está tapando este elemento? Se miran dos puntos para no confundir el visor con un
  // menú chico que se abre arriba.
  const tapado = (el, fy = 0.5) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return true;
    const libre = (fx) => { const en = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy); return !en || el.contains(en); };
    return !libre(0.25) && !libre(0.6);
  };
  // Al adjuntar una foto, un video o un documento, WhatsApp abre su editor ENCIMA del chat pero deja el
  // encabezado: su barra de herramientas (lápiz, recorte, texto…) cae justo donde va la tira y quedaba
  // tapada (01/12/2026). Se mira el renglón de la tira: si ahí debajo hay botones o íconos de WhatsApp, la
  // tira no se dibuja. El lugar de la tira se sigue reservando, así lo normal del chat nunca cae en ese
  // renglón y la tira vuelve sola al cerrar el editor o enviar.
  const esControl = (el) => {
    for (let i = 0, n = el; n && i < 4 && n.id !== "main" && n.id !== "app"; i++, n = n.parentElement) {
      if (!(n instanceof SVGElement) && !n.matches('button, [role="button"], input, canvas, [contenteditable="true"]')) continue;
      const r = n.getBoundingClientRect();
      if (r.width > 0 && r.width <= 220 && r.height <= 120) return true;
    }
    return false;
  };
  const estorbaTira = (cab) => {
    const r = cab.getBoundingClientRect(), y = r.bottom + 17;
    for (let x = r.left + 10; x < r.right - 10; x += 22) {
      for (const el of document.elementsFromPoint(x, y)) {
        if (el === html || el === document.body) break;
        if (el.closest("#ac-tira, #ac-tag, #ac-tab, #ac-rapidas, #ac-panel")) continue;
        if (esControl(el)) return true;
        break;
      }
    }
    return false;
  };
  // El visor de fotos y archivos de WhatsApp se arma con el ancho de toda la ventana, así que con el panel
  // abierto el archivo quedaba cortado. Primero se probó esconder el panel mientras tanto; Bautista lo quiere
  // siempre a la vista (26/11/2026). Entonces se busca la capa del visor y se la achica en proporción para
  // que entre en el ancho que deja el panel. Se usa `scale`, que no pisa el `transform` de WhatsApp.
  let raizVisor = null;
  const PROPS_VISOR = ["scale", "transform-origin", "height", "max-height", "bottom"];
  const soltarVisor = () => { if (raizVisor?.isConnected) for (const p of PROPS_VISOR) raizVisor.style.removeProperty(p); raizVisor = null; };
  function encajarVisor(cab) {
    if (!html.classList.contains("ac-abierto")) return soltarVisor();
    const libre = window.innerWidth - 340, alto = window.innerHeight;
    if (raizVisor && !raizVisor.isConnected) raizVisor = null;
    if (!raizVisor) {
      const main = document.querySelector("#main"), app = document.querySelector("#app");
      const r = cab.getBoundingClientRect();
      let elegido = null;
      for (let el = document.elementFromPoint(r.left + r.width * 0.25, r.top + r.height / 2); el && el !== html && el !== document.body && el !== app && !(main && el.contains(main)); el = el.parentElement) {
        if (el.offsetWidth > libre + 2 && el.offsetHeight > alto * 0.6) elegido = el;
      }
      if (!elegido) return;
      raizVisor = elegido;
      raizVisor.dataset.acAlto = Math.abs(elegido.offsetHeight - alto) <= 2 ? "1" : "";
    }
    const k = libre / raizVisor.offsetWidth;
    if (!(k > 0.3 && k < 0.999)) return soltarVisor();
    const pon = (p, v) => raizVisor.style.setProperty(p, v, "important");
    pon("transform-origin", "0 0"); pon("scale", k.toFixed(4));
    if (raizVisor.dataset.acAlto) { pon("height", `${Math.ceil(alto / k)}px`); pon("max-height", "none"); pon("bottom", "auto"); }
  }
  function ubicar() {
    const main = document.querySelector("#main");
    const cab = main?.querySelector("header"), pie = main?.querySelector("footer");
    if (cab) esconderLista(cab);
    // Con una foto, un video o un archivo abierto, WhatsApp tapa el chat con su visor: ahí no se dibuja nada
    // encima (la tira quedaba flotando sobre el PDF) y el visor se acomoda al lado del panel.
    const visor = tapado(cab);
    html.classList.toggle("ac-visor", visor);
    if (visor) encajarVisor(cab); else soltarVisor();
    // Editor de adjuntos: tapa la caja de texto (o la saca) y pone su barra donde va la tira.
    const editor = !!(pie && !visor && tapado(pie, 0.75));
    const reserva = !!(hayTira && cab && !visor);
    const conTira = reserva && !editor && !estorbaTira(cab), conRapidas = !!(hayRapidas && pie && !visor && !editor);
    html.classList.toggle("ac-con-tira", reserva);
    html.classList.toggle("ac-con-rapidas", conRapidas);
    tira.style.display = conTira ? "flex" : "none";
    rapidas.style.display = conRapidas ? "flex" : "none";
    if (conTira) { const r = cab.getBoundingClientRect(); Object.assign(tira.style, { left: `${r.left}px`, top: `${r.bottom}px`, width: `${r.width}px` }); }
    // La etiqueta va pegada al final del nombre (se mide el texto, no su caja) y solo si entra antes del
    // primer botón que haya a su derecha: si no entra, no se muestra.
    let conTag = false;
    if (hayTag && cab && !visor) {
      const t = cab.querySelector('span[dir="auto"]') || cab.querySelector("[title]");
      if (t) {
        const rango = document.createRange(); rango.selectNodeContents(t);
        const rt = rango.getBoundingClientRect(), caja = t.getBoundingClientRect();
        const izq = Math.min(rt.right, caja.right) + 10;
        Object.assign(tag.style, { display: "block", visibility: "hidden" });
        const ancho = tag.offsetWidth;
        let tope = cab.getBoundingClientRect().right;
        for (const b of botones(cab)) { if (b.contains(t)) continue; const r = b.getBoundingClientRect(); if (r.width > 0 && r.left >= rt.right - 1 && r.left < tope) tope = r.left; }
        if (rt.width > 0 && izq + ancho + 8 <= tope) { conTag = true; Object.assign(tag.style, { left: `${izq}px`, top: `${rt.top + rt.height / 2}px` }); }
      }
    }
    Object.assign(tag.style, { display: conTag ? "block" : "none", visibility: conTag ? "visible" : "hidden" });
    if (conRapidas) { const r = pie.getBoundingClientRect(); Object.assign(rapidas.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` }); }
    // El botón para reabrir el panel va justo debajo del encabezado (o de la tira): antes quedaba detrás de la tira.
    tab.style.top = cab ? `${Math.round(cab.getBoundingClientRect().bottom + (reserva ? 34 : 0) + 10)}px` : "";
  }
  setInterval(ubicar, 300);
  window.addEventListener("resize", ubicar);

  // ── Menús de WhatsApp que se abren hacia el panel ──
  // WhatsApp ubica sus menús (la flechita del mensaje, las reacciones) según el ancho de la ventana, así
  // que con el panel abierto quedaban cortados debajo. Se mira el borde derecho del chat: lo que sea chico,
  // esté quieto y se pase del borde, se corre hacia adentro. Se usa `translate`, que no pisa el `transform`
  // con el que WhatsApp los anima. Lo que todavía se está moviendo (un panel que entra deslizando) no se toca.
  const vistos = new WeakMap(), corridos = new Map();
  let menusHasta = 0;
  function acomodarMenus() {
    for (const [el, c] of corridos) if (!el.isConnected || el.style.left !== c.left || el.style.top !== c.top) { if (el.isConnected) el.style.translate = ""; corridos.delete(el); }
    if (Date.now() > menusHasta || !html.classList.contains("ac-abierto") || html.classList.contains("ac-visor") || tapado(document.querySelector("#main header"))) return;
    const app = document.querySelector("#app");
    if (!app) return;
    const tope = app.getBoundingClientRect().right, alto = window.innerHeight;
    if (tope >= window.innerWidth - 4) return;
    // Candidatos: lo que asoma por el borde del chat y, por si quedó entero debajo del panel, los menús por su rol.
    const puntas = new Set(app.querySelectorAll('[role="application"], [role="menu"], [role="listbox"], [role="dialog"]'));
    for (let y = 10; y < alto; y += 26) { const el = document.elementFromPoint(tope - 3, y); if (el && app.contains(el)) puntas.add(el); }
    const mirados = new Set();
    for (const punta of puntas) {
      let elegido = null;
      for (let el = punta; el && el !== app; el = el.parentElement) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > tope + 2 && r.left < window.innerWidth && r.width <= 480 && r.height <= alto * 0.85) elegido = el;
      }
      if (!elegido || mirados.has(elegido)) continue;
      mirados.add(elegido);
      const r = elegido.getBoundingClientRect(), v = vistos.get(elegido);
      vistos.set(elegido, { i: r.left, d: r.right });
      if (!v || Math.abs(v.i - r.left) > 0.5 || Math.abs(v.d - r.right) > 0.5) continue;
      const x = (corridos.get(elegido)?.x || 0) - (r.right - (tope - 8));
      elegido.style.translate = `${Math.round(x)}px 0`;
      corridos.set(elegido, { x, left: elegido.style.left, top: elegido.style.top });
      vistos.delete(elegido);
    }
  }
  setInterval(acomodarMenus, 110);
  new MutationObserver(() => { menusHasta = Date.now() + 1500; }).observe(document.body, { childList: true, subtree: true });

  // Escribe el texto en la caja de WhatsApp (no lo envía). Si no se puede, lo deja copiado.
  let relojAviso = null;
  const avisar = (txt, ms = 3500) => { rapidas.querySelector(".ac-aviso")?.remove(); const a = crear("span", { className: "ac-aviso", textContent: txt }); rapidas.prepend(a); rapidas.scrollLeft = 0; clearTimeout(relojAviso); relojAviso = setTimeout(() => a.remove(), ms); };
  function escribir(texto) {
    const caja = document.querySelector('#main footer [contenteditable="true"]') || document.querySelector('#main [contenteditable="true"][role="textbox"]');
    const copiar = () => navigator.clipboard?.writeText(texto).then(() => avisar("Copiado. Pegalo en el mensaje."), () => avisar("No se pudo escribir el mensaje."));
    if (!texto) return;
    if (!caja) { copiar(); return; }
    const antes = caja.textContent || "";
    const entro = () => (caja.textContent || "") !== antes;
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    caja.focus();
    const sel = window.getSelection(), rango = document.createRange();
    rango.selectNodeContents(caja); rango.collapse(false); sel.removeAllRanges(); sel.addRange(rango);
    // El editor de WhatsApp aplica lo escrito un instante después. Antes se miraba en el momento,
    // parecía que no había entrado y se escribía de nuevo: el mensaje quedaba dos veces (26/11/2026).
    // Va primero el pegado, que respeta los renglones; lo otro solo si de verdad no entró.
    (async () => {
      try { const dt = new DataTransfer(); dt.setData("text/plain", texto); caja.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); } catch {}
      await espera(250);
      if (entro()) return;
      try { document.execCommand("insertText", false, texto); } catch {}
      await espera(250);
      if (entro()) return;
      copiar();
    })();
  }

  // ── Mensajes del puente y del CRM ──
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (e.origin === EXT && d.ac === "puente") { puenteListo = true; enviar(); return; }
    if (d.ac === "ficha" && origenes.includes(e.origin) && d.id === turno) { pintarTira(d.tira || null); pintarRapidas(d.rapidas || []); pintarTag(d.tag || null); }
    // El CRM contesta una acción: el texto va a la caja (nunca se envía) y, si hay, una nota para quien atiende.
    if (d.ac === "escribir" && origenes.includes(e.origin) && d.id === turno) {
      finAccion(); pintarRapidas(listaRapidas);
      if (d.t) escribir(String(d.t).slice(0, 4000));
      if (d.aviso) avisar(String(d.aviso).slice(0, 160), 9000);
    }
  });

  // ── Diagnóstico: estructura de la pantalla, sin nombres, teléfonos ni mensajes ──
  const tapar = (s) => String(s || "").replace(/\d/g, "9").replace(/\p{L}/gu, "x").slice(0, 70);
  btnDiag.addEventListener("click", async () => {
    const main = document.querySelector("#main"), app = document.querySelector("#app");
    const ids = main ? [...main.querySelectorAll("[data-id]")] : [];
    const a = ultimoActivo;
    const d = {
      version: chrome.runtime.getManifest().version,
      app: !!app, anchoApp: app ? Math.round(app.getBoundingClientRect().width) : null, anchoVentana: window.innerWidth,
      main: !!main, cabecera: !!main?.querySelector("header"), pie: !!main?.querySelector("footer"),
      caja: !!document.querySelector('#main footer [contenteditable="true"]'),
      titulo: tapar(main?.querySelector('header span[dir="auto"]')?.textContent),
      dataIds: ids.length, muestras: ids.slice(0, 3).map((n) => tapar(n.getAttribute("data-id"))),
      pagina: a ? (a.e ? { error: a.e } : { servidor: a.servidor, lid: !!a.lid, tel: !!a.tel, grupo: !!a.grupo, nombre: !!a.nombre }) : null,
    };
    try { await navigator.clipboard.writeText(JSON.stringify(d, null, 1)); btnDiag.textContent = "Copiado"; } catch { btnDiag.textContent = "No se pudo copiar"; }
    setTimeout(() => { btnDiag.textContent = "Diagnóstico"; }, 2500);
  });

  revisar();
})();
