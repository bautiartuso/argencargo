"use client";
// Respuestas del vendedor (08/12/2026): el guion de primer contacto y las preguntas frecuentes, con
// la respuesta lista para copiar. Sin IA: el buscador es por palabras, sobre lo que está cargado en
// crm_respuestas. Lo que no está se le pregunta al dueño ("Preguntarle a Bauti"): queda pendiente, le
// llega un aviso y, cuando la contesta acá mismo (Sin responder), queda publicada para siempre.
//  - Cada fila: pregunta (cómo la hace el cliente), respuesta (lo que se manda), nota (para el
//    vendedor, no se manda), claves (palabras extra para el buscador), categoría y orden.
//  - "Primer contacto" es una categoría más, pero se muestra como pasos numerados.
//  - Cargar, corregir y archivar es del admin; el resto del equipo lee, copia y pregunta.
import { useState, useEffect, useMemo, useCallback } from "react";
import { toast, confirmDialog } from "../../lib/ui";
import { dq, useEsCelu } from "./_compat";
import { api } from "./_comun";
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

const CSS = `
.rs-bus{height:40px;width:340px;max-width:100%;box-sizing:border-box;padding:0 14px 0 38px;border-radius:11px;border:1px solid ${C.lineHi};background:rgba(0,0,0,.22) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%238b98ad' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='M20 20l-3.5-3.5'/%3E%3C/svg%3E") no-repeat 13px center;color:${C.txt};font-weight:400;font-size:14px;line-height:1;font-family:inherit;outline:none}
.rs-bus:focus{border-color:rgba(232,208,152,.55)}
.rs-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:20px 0 6px}
.rs-tab{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 13px;border-radius:999px;border:1px solid ${C.line};background:transparent;color:${C.sub};font-weight:700;font-size:12.5px;line-height:1;font-family:inherit;white-space:nowrap;cursor:pointer;transition:border-color .15s,color .15s,background .15s}
.rs-tab:hover{border-color:${C.lineHi};color:${C.txt}}
.rs-tab.on{border-color:${C.goldHi};color:${C.goldHi};background:rgba(232,208,152,.1)}
.rs-tab b{font-family:${MONO};font-size:11px;font-weight:700;opacity:.75}
.rs-tab.p b{padding:2px 7px;border-radius:999px;background:#ef4444;color:#fff;opacity:1}
.rs-row{border-top:1px solid ${C.line};padding:15px 4px}
.rs-row:first-of-type{border-top:none}
.rs-q{display:flex;justify-content:space-between;align-items:baseline;gap:16px;width:100%;padding:0;border:none;background:none;font-family:inherit;text-align:left;cursor:pointer}
.rs-q b{font-size:14.5px;font-weight:600;line-height:1.4;color:${C.txt}}
.rs-q:hover b{color:${C.goldHi}}
.rs-q span{flex-shrink:0;font-size:11.5px;color:${C.mute};white-space:nowrap}
.rs-a{margin-top:12px;max-width:820px}
.rs-txt{position:relative;white-space:pre-wrap;padding:14px 16px;border-radius:12px;border:1px solid ${C.lineHi};background:rgba(0,0,0,.28);font-size:14px;line-height:1.6;color:${C.txt}}
.rs-nota{margin:11px 0 0;padding-left:12px;border-left:2px solid rgba(232,208,152,.45);white-space:pre-wrap;font-size:12.5px;line-height:1.55;color:${C.sub}}
.rs-acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px}
.rs-btn{height:36px;padding:0 16px;border-radius:10px;border:none;background:${GOLD_GRADIENT};color:#0A1628;font-weight:800;font-size:12.5px;line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap;transition:filter .15s,transform .1s}
.rs-btn:hover{filter:brightness(1.07)}.rs-btn:active{transform:scale(.98)}.rs-btn:disabled{opacity:.5;cursor:default;filter:none}
.rs-act{height:36px;padding:0 13px;border-radius:10px;border:1px solid ${C.lineHi};background:transparent;color:${C.txt};font-weight:700;font-size:12px;line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap;transition:border-color .15s,color .15s}
.rs-act:hover{border-color:${C.goldHi};color:${C.goldHi}}
.rs-act.s{border-color:transparent;color:${C.mute};padding:0 6px}.rs-act.s:hover{color:#fca5a5;border-color:transparent}
.rs-paso{display:grid;grid-template-columns:36px minmax(0,1fr);gap:16px;padding:20px 4px;border-top:1px solid ${C.line}}
.rs-paso:first-of-type{border-top:none}
.rs-num{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;border:1px solid rgba(232,208,152,.6);font-family:${MONO};font-size:13px;font-weight:700;color:${C.goldHi}}
.rs-paso h3{margin:6px 0 0;font-size:15px;font-weight:700;line-height:1.35;color:${C.txt}}
.rs-form{display:grid;gap:10px;max-width:820px;margin-top:12px;padding:16px;border-radius:14px;border:1px solid ${C.line};background:rgba(0,0,0,.2)}
.rs-lb{font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${C.mute}}
.rs-in,.rs-ta{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid ${C.line};background:rgba(0,0,0,.22);color:${C.txt};font-weight:400;font-size:13.5px;line-height:1.5;font-family:inherit;outline:none}
.rs-ta{min-height:96px;resize:vertical}
.rs-in:focus,.rs-ta:focus{border-color:rgba(232,208,152,.5)}
.rs-chips{display:flex;gap:6px;flex-wrap:wrap}
.rs-chip{height:30px;padding:0 11px;border-radius:999px;border:1px solid ${C.line};background:transparent;color:${C.sub};font-weight:700;font-size:11.5px;line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap}
.rs-chip.on{border-color:${C.goldHi};color:${C.goldHi};background:rgba(232,208,152,.1)}
.rs-vac{padding:26px 4px;font-size:13.5px;line-height:1.6;color:${C.mute}}
.rs-sep{display:flex;align-items:center;gap:12px;margin:26px 0 2px;padding:0 4px;font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${C.mute}}
.rs-sep::after{content:"";flex:1;height:1px;background:${C.line}}
@media (max-width:759px){
  .rs-bus{width:100%}
  .rs-tabs{flex-wrap:nowrap;overflow-x:auto;margin:16px -14px 4px;padding:0 14px 4px;scrollbar-width:none}.rs-tabs::-webkit-scrollbar{display:none}
  .rs-q{flex-direction:column;gap:4px}
  .rs-paso{grid-template-columns:30px minmax(0,1fr);gap:12px}.rs-num{width:28px;height:28px;font-size:12px}
  .rs-btn,.rs-act{height:40px}
}
`;

export function RespuestasPanel({ token, admin, onPendientes }) {
  const celu = useEsCelu();
  const [filas, setFilas] = useState([]);
  const [lo, setLo] = useState(true);
  const [tab, setTab] = useState(GUION);
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(null);
  const [edit, setEdit] = useState(null); // id | "nueva"
  const [form, setForm] = useState(VACIO);
  const [preg, setPreg] = useState(null); // texto de la pregunta que se está por mandar
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    const r = await dq("crm_respuestas", { token, filters: "?select=*&estado=neq.archivada&order=orden.asc,usos.desc,created_at.asc" });
    setFilas(Array.isArray(r) ? r : []); setLo(false);
  }, [token]);
  useEffect(() => { cargar(); }, [cargar]);

  const publicadas = useMemo(() => filas.filter((f) => f.estado === "publicada"), [filas]);
  const pendientes = useMemo(() => filas.filter((f) => f.estado === "pendiente").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), [filas]);
  useEffect(() => { onPendientes?.(pendientes.length); }, [pendientes.length, onPendientes]);
  const cats = useMemo(() => { const extra = [...new Set(publicadas.map((f) => f.categoria).filter((c) => c && c !== GUION && !CATS.includes(c)))]; return [...CATS, ...extra]; }, [publicadas]);
  const cuenta = useMemo(() => { const m = {}; publicadas.forEach((f) => { m[f.categoria || ""] = (m[f.categoria || ""] || 0) + 1; }); return m; }, [publicadas]);
  const buscando = q.trim().length >= 2;
  const res = useMemo(() => (buscando ? buscar(publicadas, q) : null), [buscando, publicadas, q]);
  const guion = useMemo(() => publicadas.filter((f) => f.categoria === GUION).sort((a, b) => a.orden - b.orden || String(a.created_at).localeCompare(String(b.created_at))), [publicadas]);
  const lista = useMemo(() => { if (res) return res.lista; if (tab === "todas") return publicadas.filter((f) => f.categoria !== GUION); return publicadas.filter((f) => f.categoria === tab); }, [res, tab, publicadas]);

  const copiar = async (f) => {
    try { await navigator.clipboard.writeText(f.respuesta || ""); toast("Copiado"); } catch { toast("No se pudo copiar", "error"); return; }
    dq("rpc/crm_respuesta_usada", { method: "POST", token, body: { p_id: f.id } });
  };
  const abrirForm = (f) => { setEdit(f ? f.id : "nueva"); setForm(f ? { pregunta: f.pregunta || "", respuesta: f.respuesta || "", nota: f.nota || "", claves: f.claves || "", categoria: f.categoria || CATS[0], orden: f.orden ? String(f.orden) : "" } : { ...VACIO, categoria: tab === GUION || cats.includes(tab) ? tab : CATS[0] }); };
  const guardar = async () => {
    const pregunta = form.pregunta.trim(), respuesta = form.respuesta.trim();
    if (pregunta.length < 4 || respuesta.length < 2) { toast("Faltan la pregunta y la respuesta", "error"); return; }
    setOcupado(true);
    const ahora = new Date().toISOString();
    const body = { pregunta, respuesta, nota: form.nota.trim() || null, claves: form.claves.trim() || null, categoria: form.categoria, orden: Number(form.orden) || 0, estado: "publicada", updated_at: ahora };
    const previa = filas.find((f) => f.id === edit);
    if (previa && previa.estado === "pendiente") body.respondida_at = ahora;
    const r = edit === "nueva" ? await dq("crm_respuestas", { method: "POST", token, body }) : await dq("crm_respuestas", { method: "PATCH", token, filters: `?id=eq.${edit}`, body });
    setOcupado(false);
    if (!Array.isArray(r) || !r[0]) { toast("No se pudo guardar", "error"); return; }
    toast(previa?.estado === "pendiente" ? "Respuesta publicada" : "Guardado");
    setEdit(null); setAbierto(r[0].id); if (previa?.estado === "pendiente") setTab(form.categoria); await cargar();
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

  const formulario = () => <div className="rs-form">
    <span className="rs-lb">Pregunta</span>
    <input className="rs-in" data-enter-libre="1" value={form.pregunta} onChange={(e) => setForm({ ...form, pregunta: e.target.value })} placeholder="Como la hace el cliente" />
    <span className="rs-lb">Respuesta para mandar</span>
    <textarea className="rs-ta" value={form.respuesta} onChange={(e) => setForm({ ...form, respuesta: e.target.value })} />
    <span className="rs-lb">Nota para el vendedor</span>
    <textarea className="rs-ta" style={{ minHeight: 56 }} value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} />
    <span className="rs-lb">Dónde va</span>
    <div className="rs-chips">{[GUION, ...cats].map((c) => <button key={c} type="button" className={`rs-chip${form.categoria === c ? " on" : ""}`} onClick={() => setForm({ ...form, categoria: c })}>{c}</button>)}</div>
    <div style={{ display: "grid", gridTemplateColumns: celu ? "1fr" : "minmax(0,1fr) 120px", gap: 10 }}>
      <div style={{ display: "grid", gap: 6 }}><span className="rs-lb">Palabras para el buscador</span><input className="rs-in" data-enter-libre="1" value={form.claves} onChange={(e) => setForm({ ...form, claves: e.target.value })} /></div>
      <div style={{ display: "grid", gap: 6 }}><span className="rs-lb">Orden</span><input className="rs-in" data-enter-libre="1" inputMode="numeric" value={form.orden} onChange={(e) => setForm({ ...form, orden: e.target.value.replace(/\D/g, "").slice(0, 3) })} /></div>
    </div>
    <div className="rs-acts" style={{ marginTop: 4 }}>
      <button type="button" className="rs-btn" disabled={ocupado} onClick={guardar}>{filas.find((f) => f.id === edit)?.estado === "pendiente" ? "Publicar respuesta" : "Guardar"}</button>
      <button type="button" className="rs-act" onClick={() => setEdit(null)}>Cancelar</button>
      {edit !== "nueva" && <button type="button" className="rs-act s" onClick={() => archivar(filas.find((f) => f.id === edit))}>{filas.find((f) => f.id === edit)?.estado === "pendiente" ? "Descartar" : "Archivar"}</button>}
    </div>
  </div>;

  const cuerpo = (f) => edit === f.id ? formulario() : <div className="rs-a">
    <div className="rs-txt">{f.respuesta}</div>
    {f.nota && <p className="rs-nota">{f.nota}</p>}
    <div className="rs-acts">
      <button type="button" className="rs-btn" onClick={() => copiar(f)}>Copiar</button>
      {admin && <button type="button" className="rs-act" onClick={() => abrirForm(f)}>Editar</button>}
    </div>
  </div>;

  const fila = (f, conCat) => <div key={f.id} className="rs-row">
    <button type="button" className="rs-q" onClick={() => { setAbierto(abierto === f.id ? null : f.id); setEdit(null); }}><b>{f.pregunta}</b>{conCat && f.categoria && <span>{f.categoria}</span>}</button>
    {(abierto === f.id || edit === f.id) && cuerpo(f)}
  </div>;

  const pedir = (texto) => preg === null
    ? <button type="button" className="rs-act" onClick={() => setPreg(texto || "")}>Preguntarle a Bauti</button>
    : <div className="rs-form" style={{ marginTop: 0 }}>
      <span className="rs-lb">Tu pregunta</span>
      <textarea className="rs-ta" style={{ minHeight: 64 }} value={preg} onChange={(e) => setPreg(e.target.value)} placeholder="Qué te preguntó el cliente y qué necesitás saber" />
      <div className="rs-acts" style={{ marginTop: 0 }}><button type="button" className="rs-btn" disabled={ocupado} onClick={preguntar}>Mandar</button><button type="button" className="rs-act" onClick={() => setPreg(null)}>Cancelar</button></div>
    </div>;

  let contenido;
  if (lo) contenido = <p className="rs-vac">Cargando…</p>;
  else if (res) contenido = <>
    {res.lista.length === 0 ? <p className="rs-vac" style={{ paddingBottom: 12 }}>No hay una respuesta para “{q.trim()}”.</p> : <>{res.parecido && <div className="rs-sep">Lo más parecido</div>}{res.lista.map((f) => fila(f, true))}</>}
    <div style={{ padding: "16px 4px 0" }}>{pedir(q.trim())}</div>
  </>;
  else if (tab === "pendientes") contenido = pendientes.length === 0 ? <p className="rs-vac">No hay preguntas esperando respuesta.</p> : pendientes.map((f) => <div key={f.id} className="rs-row">
    <div className="rs-q" style={{ cursor: "default" }}><b>{f.pregunta}</b><span>{hace(f.preguntada_at || f.created_at)}</span></div>
    {edit === f.id ? formulario() : <div className="rs-acts">{admin ? <><button type="button" className="rs-btn" onClick={() => abrirForm(f)}>Contestar</button><button type="button" className="rs-act s" onClick={() => archivar(f)}>Descartar</button></> : <span style={{ fontSize: 12, color: C.mute }}>Esperando la respuesta de Bauti</span>}</div>}
  </div>);
  else if (tab === GUION) contenido = guion.length === 0 ? <p className="rs-vac">Todavía no está cargado el guion.</p> : guion.map((f, i) => <div key={f.id} className="rs-paso">
    <span className="rs-num">{i + 1}</span>
    <div style={{ minWidth: 0 }}><h3>{f.pregunta}</h3>{cuerpo(f)}</div>
  </div>);
  else contenido = lista.length === 0 ? <p className="rs-vac">Todavía no hay respuestas acá.</p> : lista.map((f) => fila(f, tab === "todas"));

  return <div>
    <style>{CSS}</style>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
      <h1 style={{ margin: 0, fontSize: celu ? 20 : 22, fontWeight: 800, color: C.txt, letterSpacing: "-0.01em" }}>Respuestas</h1>
      <div style={{ display: "flex", gap: 8, alignItems: "center", width: celu ? "100%" : "auto" }}>
        <input className="rs-bus" data-enter-libre="1" value={q} onChange={(e) => { setQ(e.target.value); setPreg(null); }} placeholder="Buscar: factura, baterías, cuánto tarda…" />
        {admin && <button type="button" className="rs-act" style={{ height: 40, flexShrink: 0 }} onClick={() => abrirForm(null)}>Nueva</button>}
      </div>
    </div>

    {!buscando && <div className="rs-tabs">
      <button type="button" className={`rs-tab${tab === GUION ? " on" : ""}`} onClick={() => setTab(GUION)}>{GUION}</button>
      <button type="button" className={`rs-tab${tab === "todas" ? " on" : ""}`} onClick={() => setTab("todas")}>Todas{publicadas.length - guion.length > 0 && <b>{publicadas.length - guion.length}</b>}</button>
      {cats.filter((c) => cuenta[c] > 0 || CATS.includes(c)).map((c) => <button key={c} type="button" className={`rs-tab${tab === c ? " on" : ""}`} onClick={() => setTab(c)}>{c}{cuenta[c] > 0 && <b>{cuenta[c]}</b>}</button>)}
      {(pendientes.length > 0 || tab === "pendientes") && <button type="button" className={`rs-tab p${tab === "pendientes" ? " on" : ""}`} onClick={() => setTab("pendientes")}>Sin responder{pendientes.length > 0 && <b>{pendientes.length}</b>}</button>}
    </div>}

    {edit === "nueva" && formulario()}
    <div style={{ marginTop: buscando ? 20 : 8 }}>{contenido}</div>
    {!buscando && !lo && tab !== "pendientes" && <div style={{ padding: "22px 4px 0", borderTop: `1px solid ${C.line}`, marginTop: 8 }}>{pedir("")}</div>}
  </div>;
}
