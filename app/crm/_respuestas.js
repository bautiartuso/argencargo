"use client";
// Chatbot del vendedor (08/12/2026; hasta el 14/12/2026 se llamaba "Respuestas"): el guion de primer
// contacto y las preguntas frecuentes, con la respuesta lista para copiar. Sin IA: el buscador es por
// palabras, sobre lo que está cargado en crm_respuestas. Lo que no está se le pregunta al dueño
// ("Preguntarle a Bauti"): queda pendiente, le llega un aviso y, cuando la contesta acá mismo
// (Sin responder), queda publicada para siempre.
//  - Cada fila: pregunta (cómo la hace el cliente), respuesta (lo que se manda), nota (para el
//    vendedor, no se manda), claves (palabras extra para el buscador), categoría y orden.
//  - Se dibuja como un chat: la pregunta es el globo del cliente y la respuesta el nuestro, tal como
//    va a salir por WhatsApp. Tocar el globo nuestro lo copia.
//  - Los temas son un índice fijo a la izquierda (en el celu, una tira que se desliza). El panel
//    ocupa el alto de la pantalla y lo único que se desliza es la charla: título, buscador y temas
//    quedan siempre a la vista. No se usa position:sticky porque el CRM pone overflow-x:hidden en
//    html y body, y con eso sticky no pega.
//  - "Primer contacto" es un tema más, pero va como pasos numerados.
//  - Cargar, corregir y archivar es del admin; el resto del equipo lee, copia y pregunta.
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { toast, confirmDialog } from "../../lib/ui";
import { dq } from "./_compat";
import { api, W } from "./_comun";
import { C, GOLD_GRADIENT, MONO } from "../gi/_base";

const GUION = "Primer contacto";
const CATS = ["Facturación e impuestos", "Qué se puede traer", "Servicios y tiempos", "Pagos", "Proveedores y compra", "Entrega y retiro", "Cómo trabajamos"];
const VACIO = { pregunta: "", respuesta: "", nota: "", claves: "", categoria: CATS[0], orden: "" };
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const palabras = (q) => norm(q).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 2);
const hace = (iso) => { if (!iso) return ""; const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5); return d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`; };

// Busca por palabras (sin tildes): primero lo que tiene todas, y si no hay nada, lo que tiene la mayoría.
function buscar(filas, q) {
  const ps = palabras(q);
  if (!ps.length) return { lista: filas, parecido: false };
  const puntuar = (f) => {
    const p = norm(f.pregunta), k = norm(`${f.claves || ""} ${f.categoria || ""}`), r = norm(`${f.respuesta || ""} ${f.nota || ""}`);
    let hay = 0, pts = 0;
    ps.forEach((w) => { const a = p.includes(w), b = k.includes(w), c = r.includes(w); if (a || b || c) hay++; pts += (a ? 3 : 0) + (b ? 2 : 0) + (c ? 1 : 0); });
    return { f, hay, pts };
  };
  const todo = filas.map(puntuar).filter((x) => x.hay > 0).sort((a, b) => b.hay - a.hay || b.pts - a.pts);
  const exactas = todo.filter((x) => x.hay === ps.length);
  if (exactas.length) return { lista: exactas.map((x) => x.f), parecido: false };
  return { lista: todo.filter((x) => x.hay >= Math.ceil(ps.length / 2)).slice(0, 6).map((x) => x.f), parecido: true };
}

const LUPA = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%23E8D098' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='M20 20l-3.5-3.5'/%3E%3C/svg%3E")`;
const CSS = `
.cb{display:grid;grid-template-columns:226px minmax(0,1fr);grid-template-rows:minmax(0,1fr);column-gap:52px;height:calc(100vh - 50px);margin-bottom:-24px}
.cb-izq{min-width:0;min-height:0;overflow-y:auto;scrollbar-width:none}
.cb-izq::-webkit-scrollbar{display:none}
.cb-der{display:flex;flex-direction:column;min-width:0;min-height:0;max-width:806px}
.cb-head{display:flex;align-items:center;justify-content:space-between;gap:12px;height:50px}
.cb-head h1{margin:0;font-size:22px;font-weight:800;letter-spacing:-.01em;color:${C.txt}}
.cb-lk{padding:4px 0;border:none;background:none;color:${C.goldHi};font-weight:700;font-size:12.5px;line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap}
.cb-lk:hover{text-decoration:underline;text-underline-offset:3px}
.cb-lk.m{color:${C.mute}}.cb-lk.m:hover{color:${C.txt}}.cb-lk.r:hover{color:#fca5a5}
.cb-lk.ok{color:#4ade80}

.cb-idx{margin-top:18px;border-left:1px solid ${C.line}}
.cb-gr{padding:18px 0 7px 16px;font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:${C.mute}}
.cb-it{display:flex;align-items:center;justify-content:space-between;gap:10px;width:calc(100% + 1px);margin-left:-1px;padding:8px 2px 8px 15px;border:none;border-left:2px solid transparent;background:none;color:${C.sub};font-weight:600;font-size:13.5px;line-height:1.25;font-family:inherit;text-align:left;cursor:pointer;transition:color .15s,border-color .15s}
.cb-it:hover{color:${C.txt}}
.cb-it.on{color:${C.goldHi};border-left-color:${C.goldHi};font-weight:700}
.cb-it b{flex-shrink:0;font-family:${MONO};font-size:11px;font-weight:600;color:${C.mute}}
.cb-it.on b{color:${C.goldHi};opacity:.8}
.cb-it.p b{padding:2px 7px;border-radius:999px;background:#ef4444;color:#fff;opacity:1}
.cb-ln{height:1px;margin:12px 0 12px 16px;background:${C.line}}

.cb-ask{flex-shrink:0;padding:0 6px 6px 0}
.cb-hilo{flex:1;min-height:0;overflow-y:auto;padding:18px 6px 30px 0;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.14) transparent;-webkit-mask-image:linear-gradient(transparent,#000 16px);mask-image:linear-gradient(transparent,#000 16px)}
.cb-caja{position:relative}
.cb-in{display:block;width:100%;height:50px;box-sizing:border-box;padding:0 48px 0 50px;border-radius:25px;border:1px solid ${C.lineHi};background:${W.caja} ${LUPA} no-repeat 19px center;color:${C.txt};font-weight:400;font-size:15px;line-height:1;font-family:inherit;outline:none;transition:border-color .15s,box-shadow .15s}
.cb-in::placeholder{color:${C.mute}}
.cb-in:focus{border-color:rgba(232,208,152,.6);box-shadow:0 0 0 4px rgba(232,208,152,.08)}
.cb-x{position:absolute;right:10px;top:10px;width:30px;height:30px;border-radius:50%;border:none;background:rgba(255,255,255,.08);color:${C.sub};font-size:15px;line-height:1;font-family:inherit;cursor:pointer}
.cb-x:hover{background:rgba(255,255,255,.14);color:${C.txt}}

.cb-dia{display:flex;justify-content:center;margin:0 0 14px}
.cb-gru{margin-top:34px}.cb-gru:first-child{margin-top:0}
.cb-dia span{max-width:100%;padding:6px 13px;border-radius:8px;background:${W.caja};font-size:12px;font-weight:700;line-height:1.35;color:${W.sub};text-align:center}
.cb-dia i{margin-right:8px;font-family:${MONO};font-style:normal;font-weight:700;color:${C.goldHi}}
.cb-par{margin-bottom:22px}
.cb-in1,.cb-out{position:relative;box-sizing:border-box;min-width:76px;padding:7px 11px 8px;border-radius:10px;font-size:14.5px;line-height:1.45;white-space:pre-wrap;word-break:break-word}
.cb-in1{width:fit-content;max-width:min(78%,560px);border-top-left-radius:2px;background:${W.inn};color:${W.innTxt}}
.cb-in1 em{display:block;margin-bottom:2px;font-style:normal;font-size:12px;font-weight:700;color:${C.goldHi}}
.cb-in1 small{float:right;margin:6px 0 -2px 14px;font-size:11px;color:${W.innSub}}
.cb-out{display:block;width:fit-content;max-width:min(84%,620px);margin:5px 0 0 auto;border:none;border-top-right-radius:2px;background:${W.out};color:#fff;font-family:inherit;text-align:left;cursor:copy;transition:filter .15s}
.cb-out:hover{filter:brightness(1.18)}
.cb-out.e{border:1px dashed ${C.lineHi};background:transparent;color:${C.mute};font-size:13px;cursor:default}.cb-out.e:hover{filter:none}
.cb-pie{display:flex;justify-content:flex-end;align-items:center;gap:16px;margin-top:6px;min-height:24px}
.cb-nota{display:flex;justify-content:center;margin:10px 0 0}
.cb-nota span{max-width:min(92%,600px);padding:7px 13px;border-radius:9px;border:1px solid rgba(232,208,152,.2);background:rgba(232,208,152,.07);white-space:pre-wrap;font-size:12.5px;line-height:1.5;color:#d8c9a3;text-align:center}
.cb-vac{padding:30px 0;font-size:13.5px;line-height:1.6;color:${C.mute};text-align:center}
.cb-fin{display:flex;justify-content:center;margin-top:34px;padding-top:20px;border-top:1px solid ${C.line}}

.cb-btn{height:36px;padding:0 16px;border-radius:10px;border:none;background:${GOLD_GRADIENT};color:#0A1628;font-weight:800;font-size:12.5px;line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap;transition:filter .15s,transform .1s}
.cb-btn:hover{filter:brightness(1.07)}.cb-btn:active{transform:scale(.98)}.cb-btn:disabled{opacity:.5;cursor:default;filter:none}
.cb-form{display:grid;gap:10px;margin:8px 0 22px;padding:16px;border-radius:14px;border:1px solid ${C.line};background:rgba(0,0,0,.2)}
.cb-lb{font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${C.mute}}
.cb-inp,.cb-ta{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid ${C.line};background:rgba(0,0,0,.22);color:${C.txt};font-weight:400;font-size:13.5px;line-height:1.5;font-family:inherit;outline:none}
.cb-ta{min-height:96px;resize:vertical}
.cb-inp:focus,.cb-ta:focus{border-color:rgba(232,208,152,.5)}
.cb-chips{display:flex;gap:6px;flex-wrap:wrap}
.cb-chip{height:30px;padding:0 11px;border-radius:999px;border:1px solid ${C.line};background:transparent;color:${C.sub};font-weight:700;font-size:11.5px;line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap}
.cb-chip.on{border-color:${C.goldHi};color:${C.goldHi};background:rgba(232,208,152,.1)}
.cb-dos{display:flex;gap:10px}.cb-dos>div{display:grid;gap:6px;flex:1;min-width:0}.cb-dos>div:last-child{flex:0 0 120px}
.cb-acts{display:flex;gap:16px;flex-wrap:wrap;align-items:center}

@media (min-width:820px) and (max-width:1099px){.cb{grid-template-columns:188px minmax(0,1fr);column-gap:30px}}
@media (max-width:819px){
  .cb{display:flex;flex-direction:column;align-items:stretch;height:calc(100vh - 74px);height:calc(100dvh - 74px);margin-bottom:-40px}
  .cb-izq,.cb-der{display:contents}
  .cb-head{order:1;flex-shrink:0;height:auto}.cb-head h1{font-size:20px}
  .cb-ask{order:2;padding:12px 0 4px}
  .cb-idx{order:3;flex-shrink:0;display:flex;gap:22px;margin:0 -14px;padding:0 14px;border-left:none;border-bottom:1px solid ${C.line};overflow-x:auto;scrollbar-width:none}
  .cb-idx::-webkit-scrollbar{display:none}
  .cb-gr,.cb-ln{display:none}
  .cb-it{flex-shrink:0;width:auto;gap:7px;margin:0 0 -1px;padding:11px 0 10px;border-left:none;border-bottom:2px solid transparent;white-space:nowrap}
  .cb-it.on{border-bottom-color:${C.goldHi}}
  .cb-hilo{order:4;margin:0 -14px;padding:16px 14px 28px;scrollbar-width:none;-webkit-mask-image:none;mask-image:none}
  .cb-hilo::-webkit-scrollbar{display:none}
  .cb-in{height:46px;border-radius:23px;font-size:16px}.cb-x{top:8px}
  .cb-in1{max-width:86%}.cb-out{max-width:90%}
  .cb-btn{height:40px}.cb-lk{padding:8px 0;font-size:13px}
  .cb-dos{flex-direction:column}.cb-dos>div:last-child{flex:1}
}
`;

export function RespuestasPanel({ token, admin, onPendientes }) {
  const [filas, setFilas] = useState([]);
  const [lo, setLo] = useState(true);
  const [tab, setTab] = useState(GUION);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState(null); // id | "nueva"
  const [form, setForm] = useState(VACIO);
  const [preg, setPreg] = useState(null); // texto de la pregunta que se está por mandar
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(null);
  const tCopiado = useRef(null);
  const hilo = useRef(null);
  const arriba = () => { try { hilo.current.scrollTop = 0; } catch {} };

  const cargar = useCallback(async () => {
    const r = await dq("crm_respuestas", { token, filters: "?select=*&estado=neq.archivada&order=orden.asc,usos.desc,created_at.asc" });
    setFilas(Array.isArray(r) ? r : []); setLo(false);
  }, [token]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => () => clearTimeout(tCopiado.current), []);

  const publicadas = useMemo(() => filas.filter((f) => f.estado === "publicada"), [filas]);
  const pendientes = useMemo(() => filas.filter((f) => f.estado === "pendiente").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), [filas]);
  useEffect(() => { onPendientes?.(pendientes.length); }, [pendientes.length, onPendientes]);
  const cats = useMemo(() => { const extra = [...new Set(publicadas.map((f) => f.categoria).filter((c) => c && c !== GUION && !CATS.includes(c)))]; return [...CATS, ...extra]; }, [publicadas]);
  const cuenta = useMemo(() => { const m = {}; publicadas.forEach((f) => { m[f.categoria || ""] = (m[f.categoria || ""] || 0) + 1; }); return m; }, [publicadas]);
  const buscando = q.trim().length >= 2;
  const res = useMemo(() => (buscando ? buscar(publicadas, q) : null), [buscando, publicadas, q]);
  const guion = useMemo(() => publicadas.filter((f) => f.categoria === GUION).sort((a, b) => a.orden - b.orden || String(a.created_at).localeCompare(String(b.created_at))), [publicadas]);

  const copiar = async (f) => {
    // Si está marcando un pedazo del texto para copiarlo a mano, no se le pisa.
    try { if (String(window.getSelection?.() || "").trim()) return; } catch {}
    try { await navigator.clipboard.writeText(f.respuesta || ""); } catch { toast("No se pudo copiar", "error"); return; }
    setCopiado(f.id); clearTimeout(tCopiado.current); tCopiado.current = setTimeout(() => setCopiado(null), 1800);
    dq("rpc/crm_respuesta_usada", { method: "POST", token, body: { p_id: f.id } });
  };
  const ir = (t) => { setTab(t); setQ(""); setPreg(null); setEdit(null); arriba(); };
  const abrirForm = (f) => { setEdit(f ? f.id : "nueva"); setForm(f ? { pregunta: f.pregunta || "", respuesta: f.respuesta || "", nota: f.nota || "", claves: f.claves || "", categoria: f.categoria || CATS[0], orden: f.orden ? String(f.orden) : "" } : { ...VACIO, categoria: tab === GUION || cats.includes(tab) ? tab : CATS[0] }); };
  const guardar = async () => {
    const pregunta = form.pregunta.trim(), respuesta = form.respuesta.trim();
    if (pregunta.length < 4 || respuesta.length < 2) { toast("Faltan la pregunta y la respuesta", "error"); return; }
    setOcupado(true);
    const ahora = new Date().toISOString();
    const body = { pregunta, respuesta, nota: form.nota.trim() || null, claves: form.claves.trim() || null, categoria: form.categoria, orden: Number(form.orden) || 0, estado: "publicada", updated_at: ahora };
    const eraPendiente = filas.find((f) => f.id === edit)?.estado === "pendiente";
    if (eraPendiente) body.respondida_at = ahora;
    const r = edit === "nueva" ? await dq("crm_respuestas", { method: "POST", token, body }) : await dq("crm_respuestas", { method: "PATCH", token, filters: `?id=eq.${edit}`, body });
    setOcupado(false);
    if (!Array.isArray(r) || !r[0]) { toast("No se pudo guardar", "error"); return; }
    toast(eraPendiente ? "Respuesta publicada" : "Guardado");
    setEdit(null); if (eraPendiente || edit === "nueva") { setTab(form.categoria); setQ(""); } await cargar();
  };
  const archivar = async (f) => {
    if (!await confirmDialog(f.estado === "pendiente" ? "¿Descartar esta pregunta?" : "¿Archivar esta respuesta? Deja de verse en el buscador.")) return;
    await dq("crm_respuestas", { method: "PATCH", token, filters: `?id=eq.${f.id}`, body: { estado: "archivada", updated_at: new Date().toISOString() } });
    setEdit(null); await cargar();
  };
  const preguntar = async () => {
    const texto = String(preg || "").trim();
    if (texto.length < 6) { toast("Escribí la pregunta completa", "error"); return; }
    setOcupado(true);
    const r = await api("/api/crm/respuestas", { pregunta: texto });
    setOcupado(false);
    if (!r?.ok) { toast(r?.error || "No se pudo mandar", "error"); return; }
    toast("Listo, le llegó a Bauti"); setPreg(null); setQ(""); setTab("pendientes"); await cargar();
  };

  const formulario = () => { const previa = filas.find((f) => f.id === edit); const pend = previa?.estado === "pendiente"; return <div className="cb-form">
    <span className="cb-lb">Pregunta</span>
    <input className="cb-inp" data-enter-libre="1" value={form.pregunta} onChange={(e) => setForm({ ...form, pregunta: e.target.value })} placeholder="Como la hace el cliente" />
    <span className="cb-lb">Respuesta para mandar</span>
    <textarea className="cb-ta" value={form.respuesta} onChange={(e) => setForm({ ...form, respuesta: e.target.value })} />
    <span className="cb-lb">Nota para el vendedor</span>
    <textarea className="cb-ta" style={{ minHeight: 56 }} value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} />
    <span className="cb-lb">Dónde va</span>
    <div className="cb-chips">{[GUION, ...cats].map((c) => <button key={c} type="button" className={`cb-chip${form.categoria === c ? " on" : ""}`} onClick={() => setForm({ ...form, categoria: c })}>{c}</button>)}</div>
    <div className="cb-dos">
      <div><span className="cb-lb">Palabras para el buscador</span><input className="cb-inp" data-enter-libre="1" value={form.claves} onChange={(e) => setForm({ ...form, claves: e.target.value })} /></div>
      <div><span className="cb-lb">Orden</span><input className="cb-inp" data-enter-libre="1" inputMode="numeric" value={form.orden} onChange={(e) => setForm({ ...form, orden: e.target.value.replace(/\D/g, "").slice(0, 3) })} /></div>
    </div>
    <div className="cb-acts" style={{ marginTop: 4 }}>
      <button type="button" className="cb-btn" disabled={ocupado} onClick={guardar}>{pend ? "Publicar respuesta" : "Guardar"}</button>
      <button type="button" className="cb-lk m" onClick={() => setEdit(null)}>Cancelar</button>
      {previa && <button type="button" className="cb-lk m r" style={{ marginLeft: "auto" }} onClick={() => archivar(previa)}>{pend ? "Descartar" : "Archivar"}</button>}
    </div>
  </div>; };

  // Lo nuestro: el globo que sale por WhatsApp (tocarlo lo copia), la nota para el vendedor y las acciones.
  const nuestro = (f) => <>
    <button type="button" className="cb-out" onClick={() => copiar(f)}>{f.respuesta}</button>
    <div className="cb-pie">
      {admin && <button type="button" className="cb-lk m" onClick={() => abrirForm(f)}>Editar</button>}
      <button type="button" className={`cb-lk${copiado === f.id ? " ok" : ""}`} onClick={() => copiar(f)}>{copiado === f.id ? "Copiado ✓" : "Copiar"}</button>
    </div>
    {f.nota && <div className="cb-nota"><span>{f.nota}</span></div>}
  </>;
  // Un intercambio: lo que pregunta el cliente y lo que se le contesta.
  const par = (f, conCat) => <div key={f.id} className="cb-par">
    {edit === f.id ? formulario() : <><div className="cb-in1">{conCat && f.categoria && <em>{f.categoria}</em>}{f.pregunta}</div>{nuestro(f)}</>}
  </div>;
  const paso = (f, i) => <div key={f.id} className="cb-par">
    <div className="cb-dia"><span><i>{i + 1}</i>{f.pregunta}</span></div>
    {edit === f.id ? formulario() : nuestro(f)}
  </div>;

  const pedir = (texto, fuerte) => preg === null
    ? <button type="button" className={fuerte ? "cb-btn" : "cb-lk"} onClick={() => setPreg(texto || "")}>Preguntarle a Bauti</button>
    : <div className="cb-form" style={{ width: "100%", margin: 0 }}>
      <span className="cb-lb">Tu pregunta</span>
      <textarea className="cb-ta" style={{ minHeight: 64 }} value={preg} onChange={(e) => setPreg(e.target.value)} placeholder="Qué te preguntó el cliente y qué necesitás saber" />
      <div className="cb-acts"><button type="button" className="cb-btn" disabled={ocupado} onClick={preguntar}>Mandar</button><button type="button" className="cb-lk m" onClick={() => setPreg(null)}>Cancelar</button></div>
    </div>;

  let contenido;
  if (lo) contenido = <p className="cb-vac">Cargando…</p>;
  else if (res) contenido = <>
    {res.lista.length === 0
      ? <div className="cb-par"><div className="cb-in1">{q.trim()}</div><div className="cb-out e">No tengo una respuesta para eso.</div></div>
      : <>{res.parecido && <div className="cb-dia"><span>Lo más parecido</span></div>}{res.lista.map((f) => par(f, true))}</>}
    <div className="cb-fin">{pedir(q.trim(), res.lista.length === 0)}</div>
  </>;
  else if (tab === "pendientes") contenido = pendientes.length === 0 ? <p className="cb-vac">No hay preguntas esperando respuesta.</p> : pendientes.map((f) => <div key={f.id} className="cb-par">
    <div className="cb-in1">{f.pregunta}<small>{hace(f.preguntada_at || f.created_at)}</small></div>
    {edit === f.id ? formulario() : admin
      ? <div className="cb-pie" style={{ marginTop: 10 }}><button type="button" className="cb-lk m r" onClick={() => archivar(f)}>Descartar</button><button type="button" className="cb-btn" onClick={() => abrirForm(f)}>Contestar</button></div>
      : <div className="cb-out e">Esperando la respuesta de Bauti</div>}
  </div>);
  else if (tab === GUION) contenido = guion.length === 0 ? <p className="cb-vac">Todavía no está cargado el guion.</p> : guion.map(paso);
  else if (tab === "todas") {
    const grupos = cats.map((c) => [c, publicadas.filter((f) => f.categoria === c)]).filter(([, l]) => l.length > 0);
    const sueltas = publicadas.filter((f) => f.categoria !== GUION && !cats.includes(f.categoria));
    contenido = grupos.length + sueltas.length === 0 ? <p className="cb-vac">Todavía no hay respuestas cargadas.</p> : <>
      {grupos.map(([c, l]) => <div key={c} className="cb-gru"><div className="cb-dia"><span>{c}</span></div>{l.map((f) => par(f, false))}</div>)}
      {sueltas.length > 0 && <div className="cb-gru">{sueltas.map((f) => par(f, false))}</div>}
    </>;
  } else { const lista = publicadas.filter((f) => f.categoria === tab); contenido = lista.length === 0 ? <p className="cb-vac">Todavía no hay respuestas acá.</p> : lista.map((f) => par(f, false)); }

  const item = (k, l, n, extra = "") => <button key={k} type="button" className={`cb-it${extra}${!buscando && tab === k ? " on" : ""}`} onClick={() => ir(k)}><span>{l}</span>{n > 0 && <b>{n}</b>}</button>;

  return <div className="cb">
    <style>{CSS}</style>
    <div className="cb-izq">
      <div className="cb-head">
        <h1>Chatbot</h1>
        {admin && <button type="button" className="cb-lk" onClick={() => { abrirForm(null); arriba(); }}>+ Nueva</button>}
      </div>
      <nav className="cb-idx">
        {item(GUION, GUION, guion.length)}
        <div className="cb-gr">Preguntas</div>
        {item("todas", "Todas", publicadas.length - guion.length)}
        {cats.filter((c) => cuenta[c] > 0 || CATS.includes(c)).map((c) => item(c, c, cuenta[c] || 0))}
        {(pendientes.length > 0 || tab === "pendientes") && <><div className="cb-ln" />{item("pendientes", "Sin responder", pendientes.length, " p")}</>}
      </nav>
    </div>
    <div className="cb-der">
      <div className="cb-ask"><div className="cb-caja">
        <input className="cb-in" data-enter-libre="1" value={q} onChange={(e) => { setQ(e.target.value); setPreg(null); arriba(); }} placeholder="¿Qué te pregunta el cliente?" />
        {q && <button type="button" className="cb-x" aria-label="Borrar" onClick={() => { setQ(""); setPreg(null); }}>✕</button>}
      </div></div>
      <div className="cb-hilo" ref={hilo}>
        {edit === "nueva" && formulario()}
        {contenido}
        {!buscando && !lo && tab !== "pendientes" && <div className="cb-fin">{pedir("")}</div>}
      </div>
    </div>
  </div>;
}
