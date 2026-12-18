"use client";
// Seguimiento del vendedor (v4, 08/12/2026). Una sola cola de trabajo: "Para hoy" junta a quién hay
// que escribirle hoy y por qué, y las solapas muestran cada motivo entero (sin contestar, quedamos en
// algo, cotizaciones abiertas, nuevos, recompra, dormidos, perdidos). Las reglas —qué motivo le toca
// a cada persona, cuánto descansa entre un mensaje y otro, qué entra en "Para hoy"— están en
// lib/crm-seguimiento.js (motivo / armarCola), sobre las filas de crm_personas().
//  - Se tilda solo: al escribirle (desde acá o desde el celular) la persona sale de la cola, porque
//    los descansos se miden contra el último mensaje del chat y el último contacto registrado.
//  - El mensaje es el que escribió la IA con el análisis; si no hay uno que sirva para ese motivo, el
//    armado con la voz de Bauti (lib/crm-mensaje.js). Se puede corregir antes de mandarlo.
//  - "Sin contestar" abre el chat del CRM con el borrador; el resto abre WhatsApp con el texto puesto.
//  - Primer contacto desde el número del vendedor (18/12/2026): a quien todavía no tiene chat en su
//    línea el mensaje le sale con la presentación ("Juani de Argencargo por aca, estabas hablando con
//    Bauti por…") y se abre WhatsApp aunque sea un "sin contestar": ese chat no está en su bandeja.
import { useState, useEffect, useMemo, useCallback } from "react";
import { apodoDe } from "../../lib/apodos";
import { toast } from "../../lib/ui";
import DatePicker from "../components/DatePicker";
import { hoyAR } from "../../lib/fecha-ar";
import { mensajeBase, mensajeCola, mensajePrimerContacto } from "../../lib/crm-mensaje";
import { dq, dqPage, useEsCelu } from "./_compat";
import { api, fmtTel, VISTA } from "./_comun";
import { C, GOLD_GRADIENT, MONO } from "../gi/_base";
import { n, dias, diasTxt, fechaDM, fmtUsd, waNum, importaciones, esLead, nombreDe, enCurso, armarCola, SOLAPAS, COLOR_SOLAPA, MOTIVOS_PERDIDA } from "../../lib/crm-seguimiento";

const TANDA = 40;
// Solo las columnas que usa la cola (la fila entera pesa el doble y se baja cada vez que se abre).
const COLUMNAS = "clave,id,contact_id,client_code,first_name,last_name,company_name,whatsapp,phone,wa_name,tax_condition,created_at,marketing_opt_out,last_followup_at,followup_status,followup_next_at,stage,source,campaign_name,last_in_at,last_out_at,last_msg_at,last_direction,last_preview,unread,ops_activas,ops_cerradas,ultima_op_code,ultima_op_fecha,ultima_op_cierre,cadencia_dias,facturado_usd,quotes_total,ultima_quote_fecha,ultima_quote_total,ultima_quote_canal,bultos_sin_op,claims_pendientes,mar_total,mar_activos,mar_ultima_fecha,contactos,ultimo_contacto_at,ultimo_outcome,ultimo_note,intentos_sin_respuesta,salidas_sin_resp,no_contactar_at,no_contactar_nota,temperatura,lectura,siguiente,mensaje,quien_manual,analizado_at,analisis_error,es_mybox,extra,uq";
// Servicio de una cotización → canal de operación, para buscarle el margen.
const canalOp = (k) => { const x = String(k || "").toLowerCase(); if (/mar/.test(x)) return /maritimo_a|blanco|lcl|fcl/.test(x) ? "maritimo_blanco" : "maritimo_negro"; if (/a[eé]r|courier/.test(x)) return "aereo_blanco"; return "todos"; };
const ESTADO = { enviado: "contactado", sin_respuesta: "contactado", respondio: "respondio", va_a_importar: "va_a_importar", mas_adelante: "mas_adelante", no_interesado: "no_interesado", no_contactar: "no_contactar", reactivar: "sin_contacto" };
const OUT_LBL = { respondio: "Respondió", sin_respuesta: "Sin respuesta", va_a_importar: "Va a importar", mas_adelante: "Más adelante", no_interesado: "Perdido", no_contactar: "No contactar", enviado: "Mensaje enviado", nota: "Nota" };
const COND = { responsable_inscripto: "Responsable inscripto", monotributo: "Monotributo", monotributista: "Monotributo", consumidor_final: "Consumidor final", ninguna: "Consumidor final" };
const alDia = (c) => !!c.analizado_at && (!c.last_msg_at || new Date(c.analizado_at) >= new Date(c.last_msg_at));
const pilaDe = (c) => apodoDe(c.first_name || c.wa_name || "");
const diaMes = (ts) => { const d = new Date(ts); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`; };

// El WhatsApp para esta persona según por qué está en la cola.
function mensajeDe(c) {
  const m = c.m;
  if (m.tab === "sin_contestar") return alDia(c) && c.mensaje ? c.mensaje : "";
  // El análisis nuevo (con extra) ya sabe de la entrega y de la cotización enviada; el anterior no.
  if (c.mensaje && alDia(c) && (c.extra || (!m.posEntrega && m.tab !== "cotizaciones"))) return c.mensaje;
  const pila = pilaDe(c); const vuelta = n(c.contactos); const producto = c.extra?.producto || "";
  const presentarse = !c.last_msg_at && importaciones(c) === 0;
  if (m.posEntrega) return mensajeCola({ clave: c.clave, tipo: "entrega", pila, vuelta });
  if (m.tab === "cotizaciones") return mensajeCola({ clave: c.clave, tipo: c.uq?.enviada ? "coti_enviada" : "coti_portal", pila, producto, presentarse, vuelta });
  if (m.tab === "nuevos") return mensajeCola({ clave: c.clave, tipo: c.last_msg_at ? "nuevo_chat" : "nuevo", pila, producto, presentarse, vuelta });
  if (c.mensaje) return c.mensaje;
  const grupo = esLead(c) ? "lead" : importaciones(c) > 0 ? "importo" : n(c.quotes_total) > 0 ? "cotizo" : "nunca";
  return mensajeBase({ clave: c.clave, grupo, pila, presentarse, producto, vuelta });
}

// Lo que se sabe de la persona, en etiquetas: primero lo que dicen los datos, después lo que leyó la IA.
function etiquetasDe(c) {
  const x = c.extra || {}; const imps = importaciones(c); const sabe = [];
  if (imps > 0) sabe.push(`${imps} importaci${imps === 1 ? "ón" : "ones"}`);
  if (esLead(c)) sabe.push("Sin registrar"); else if (COND[c.tax_condition]) sabe.push(COND[c.tax_condition]);
  if (c.source === "ad") sabe.push("Llegó por anuncio");
  const ya = sabe.join(" ").toLowerCase();
  for (const t of Array.isArray(x.sabe) ? x.sabe : []) { if (!ya.includes(String(t).toLowerCase().slice(0, 9))) sabe.push(t); }
  const falta = (Array.isArray(x.falta) ? x.falta : []).map((t) => `Falta: ${t}`);
  const freno = x.objecion && x.objecion !== "ninguna" ? [`Lo frena: ${x.objecion === "otro" ? "otra cosa" : x.objecion}`] : [];
  return { sabe, falta, freno };
}

const CSS = `
.sg-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:20px 0 16px}
.sg-tab{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 13px;border-radius:999px;border:1px solid ${C.line};background:transparent;color:${C.sub};font-weight:700;font-size:12.5px;line-height:1;font-family:inherit;white-space:nowrap;cursor:pointer;transition:border-color .15s,color .15s,background .15s}
.sg-tab i{width:7px;height:7px;border-radius:50%;background:var(--c);opacity:.75}
.sg-tab b{font-weight:800;color:${C.mute};font-variant-numeric:tabular-nums}
.sg-tab:hover{border-color:${C.lineHi};color:${C.txt}}
.sg-tab.on{border-color:${C.goldHi};background:rgba(232,208,152,.12);color:${C.goldHi}}.sg-tab.on b{color:${C.goldHi}}.sg-tab.on i{opacity:1}
.sg-head,.sg-row{display:grid;grid-template-columns:minmax(150px,1fr) minmax(200px,1.45fr) minmax(210px,1.6fr) 138px 116px;gap:16px;align-items:center;padding-left:16px;padding-right:12px}
.sg-head{font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${C.mute};padding-bottom:8px}
.sg-row{position:relative;padding-top:12px;padding-bottom:12px;border-top:1px solid rgba(255,255,255,.06);cursor:pointer;transition:background .15s}
.sg-row::before{content:"";position:absolute;left:0;top:11px;bottom:11px;width:3px;border-radius:3px;background:var(--c)}
.sg-row:hover{background:rgba(255,255,255,.025)}
.sg-row.on{background:rgba(201,164,106,.06);border-radius:14px;border-top-color:transparent;cursor:default}
.sg-row.on + .sg-row{border-top-color:transparent}
.sg-row.zz{opacity:.62}.sg-row.zz:hover,.sg-row.zz.on{opacity:1}
.sg-n{font-weight:700;font-size:13.5px;color:${C.txt};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sg-s{margin-top:3px;font:500 11px/1.3 ${MONO};color:${C.mute};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sg-m{font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--c)}
.sg-d{margin-top:3px;font-size:12.5px;line-height:1.42;color:${C.txt}}
.sg-q{font-size:12.5px;line-height:1.42;color:rgba(238,242,248,.8)}
.sg-q small{display:block;margin-top:3px;font-size:11px;color:${C.mute}}
.sg-p{text-align:right;font:700 12.5px/1.2 ${MONO};color:#86efac;white-space:nowrap}
.sg-p small{display:block;margin-top:3px;font:600 10.5px/1.2 Inter,sans-serif;color:${C.mute}}
.sg-btn{height:36px;border-radius:10px;border:none;background:${GOLD_GRADIENT};color:#0A1628;font-weight:800;font-size:12.5px;line-height:1;font-family:inherit;cursor:pointer;transition:filter .15s,transform .1s}
.sg-btn:hover{filter:brightness(1.07)}.sg-btn:active{transform:scale(.98)}
.sg-btn.g{background:transparent;border:1px solid ${C.lineHi};color:${C.txt};font-weight:700}
.sg-btn.g:hover{filter:none;border-color:${C.goldHi};color:${C.goldHi}}
.sg-zz{text-align:center;font-size:11.5px;font-weight:600;color:${C.mute}}
.sg-det{grid-column:1/-1;display:grid;grid-template-columns:1.25fr 1fr;gap:26px;margin-top:12px;padding:16px 4px 6px 0;border-top:1px dashed rgba(255,255,255,.1);cursor:default}
.sg-lb{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:0 0 7px;font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${C.mute}}
.sg-lk{background:none;border:none;padding:0;font-weight:700;font-size:11.5px;line-height:1;font-family:inherit;letter-spacing:0;text-transform:none;color:${C.goldHi};cursor:pointer}
.sg-lk:disabled{color:${C.mute};cursor:default}
.sg-msg{display:block;width:100%;box-sizing:border-box;min-height:84px;padding:12px 14px;border-radius:12px;border:1px solid ${C.lineHi};background:rgba(0,0,0,.28);color:${C.txt};font-weight:400;font-size:13.5px;line-height:1.55;font-family:inherit;resize:vertical;outline:none}
.sg-msg:focus{border-color:rgba(232,208,152,.55)}
.sg-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.sg-act{height:34px;padding:0 13px;border-radius:10px;border:1px solid ${C.lineHi};background:transparent;color:${C.txt};font-weight:700;font-size:12px;line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap;transition:border-color .15s,color .15s}
.sg-act:hover{border-color:${C.goldHi};color:${C.goldHi}}
.sg-act.on{border-color:${C.goldHi};color:${C.goldHi};background:rgba(232,208,152,.1)}
.sg-act.r{color:#fca5a5;border-color:rgba(248,113,113,.35)}.sg-act.r:hover,.sg-act.r.on{border-color:#f87171;color:#fecaca;background:rgba(248,113,113,.08)}
.sg-act.s{border-color:transparent;color:${C.mute};padding:0 6px}.sg-act.s:hover{color:#fca5a5;border-color:transparent}
.sg-form{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px;padding:12px;border-radius:12px;background:rgba(0,0,0,.2);border:1px solid ${C.line}}
.sg-in{flex:1 1 200px;height:36px;box-sizing:border-box;padding:0 12px;border-radius:9px;border:1px solid ${C.line};background:rgba(0,0,0,.22);color:${C.txt};font-weight:400;font-size:13px;line-height:1;font-family:inherit;outline:none}
.sg-in:focus{border-color:rgba(232,208,152,.5)}
.sg-chips{display:flex;gap:6px;flex-wrap:wrap}
.sg-chip{padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:700;border:1px solid rgba(134,239,172,.35);color:#86efac}
.sg-chip.f{border-color:rgba(251,191,36,.5);color:#fbbf24;background:rgba(251,191,36,.07)}
.sg-chip.x{border-color:rgba(248,113,113,.4);color:#fca5a5}
.sg-chip.n{border-color:${C.line};color:${C.sub}}
.sg-chat{font-size:12px;line-height:1.55;color:${C.sub}}.sg-chat b{color:rgba(238,242,248,.88);font-weight:600}
.sg-txt{margin:0;font-size:12.5px;line-height:1.55;color:${C.sub}}
.sg-mas{display:block;margin:16px auto 0;height:36px;padding:0 18px;border-radius:10px;border:1px solid ${C.line};background:transparent;color:${C.sub};font-weight:700;font-size:12.5px;line-height:1;font-family:inherit;cursor:pointer}
.sg-mas:hover{border-color:${C.lineHi};color:${C.txt}}
.sg-sep{display:flex;align-items:center;gap:12px;margin:22px 0 4px;padding:0 4px;font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:${C.mute}}
.sg-sep::after{content:"";flex:1;height:1px;background:${C.line}}
.sg-bus{height:36px;width:220px;box-sizing:border-box;padding:0 12px 0 34px;border-radius:10px;border:1px solid ${C.line};background:rgba(0,0,0,.22) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='15' height='15' viewBox='0 0 24 24' fill='none' stroke='%238b98ad' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='M21 21l-4.3-4.3'/%3E%3C/svg%3E") 11px center no-repeat;color:${C.txt};font-weight:400;font-size:13px;line-height:1;font-family:inherit;outline:none}
.sg-bus:focus{border-color:rgba(232,208,152,.5)}
@media (max-width:759px){
  .sg-tabs{flex-wrap:nowrap;overflow-x:auto;margin:16px -14px 12px;padding:0 14px 4px;scrollbar-width:none}.sg-tabs::-webkit-scrollbar{display:none}
  .sg-head{display:none}
  .sg-row{display:block;padding:14px 4px 14px 16px}
  .sg-row.on{padding-right:12px}
  .sg-n{white-space:normal}.sg-m{margin-top:10px}
  .sg-q{margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,.05)}
  .sg-p{position:absolute;right:6px;top:14px;font-size:12px}.sg-row.on .sg-p{right:12px}
  .sg-c1{padding-right:96px}
  .sg-btn{display:block;width:100%;height:42px;margin-top:12px;font-size:13.5px}
  .sg-zz{margin-top:10px;text-align:left}
  .sg-det{display:block;margin-top:14px;padding:14px 0 2px}
  .sg-det > div + div{margin-top:18px}
  .sg-act{height:38px}
  .sg-bus{width:100%}
}`;

function SeguimientoPanelBase({ token, ir, perfil }) {
  const celu = useEsCelu();
  const [rows, setRows] = useState([]); const [lo, setLo] = useState(true); const [err, setErr] = useState("");
  const [tab, setTab] = useState("hoy"); const [q, setQ] = useState(""); const [ver, setVer] = useState(TANDA); const [verZz, setVerZz] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [borr, setBorr] = useState({}); // el mensaje corregido a mano, por persona
  const [chat, setChat] = useState({}); const [hist, setHist] = useState({});
  const [acc, setAcc] = useState(null); // {clave, tipo: volver | nota | perdido | nc, note, next}
  const [analizando, setAnalizando] = useState(null);
  useEffect(() => { setVer(TANDA); setVerZz(false); setAbierto(null); setAcc(null); }, [tab]);
  useEffect(() => { setVer(TANDA); }, [q]);

  const cargar = useCallback(async () => {
    setLo(true); setErr("");
    let todo = []; let desde = 0;
    while (true) { const r = await dqPage("rpc/crm_personas", { token, filters: `?select=${COLUMNAS}`, desde, hasta: desde + 999 }); if (r.error) { setErr("No pudimos cargar el seguimiento."); break; } todo = todo.concat(r.rows); if (r.rows.length < 1000) break; desde += 1000; }
    setRows(todo); setLo(false);
  }, [token]);
  useEffect(() => { cargar(); }, [cargar]);
  // "En juego" en ganancia (admin y vendedor): margen por servicio y margen histórico de cada cliente.
  // Al empleado común la ruta le dice que no y sigue viendo el total.
  const [mg, setMg] = useState(null);
  useEffect(() => { api("/api/crm/margenes").then((r) => { if (r && r.canales) setMg(r); }).catch(() => {}); }, []);
  const enJuego = (c) => {
    const m = c.m;
    if (!(m.monto > 0)) return null;
    if (!mg) return { v: m.monto, t: m.montoTxt };
    const mc = m.montoTxt === "por importación" ? mg.clientes?.[c.id] : 0;
    if (mc > 0) return { v: m.monto * Math.min(mc, 1), t: "ganancia por importación", total: m.monto };
    const k = m.montoTxt === "cotización" ? canalOp(c.uq?.canal || c.ultima_quote_canal) : "todos";
    const margen = (mg.canales?.[k]?.n >= 5 ? mg.canales[k] : mg.canales?.todos)?.margen;
    if (!(margen > 0)) return { v: m.monto, t: m.montoTxt };
    return { v: m.monto * margen, t: "ganancia estimada", est: true, total: m.monto };
  };

  // Quiénes ya tienen chat en el número del vendedor (los demás reciben la presentación).
  const esVendedor = perfil?.role === "empleado" && !!perfil?.is_vendedor;
  const [mias, setMias] = useState(null);
  useEffect(() => {
    if (!esVendedor) return;
    let vivo = true;
    (async () => {
      const s = await api("/api/crm/conectar").catch(() => null);
      const ids = (Array.isArray(s?.numeros) ? s.numeros : []).map((x) => String(x.phone_number_id)).filter((x) => /^[0-9]+$/.test(x));
      const k = new Set(); const cl = new Set();
      for (let desde = 0; ids.length; desde += 1000) {
        const r = await dqPage("crm_contacts", { token, filters: `?phone_number_id=in.(${ids.join(",")})&select=id,client_id&order=id.asc`, desde, hasta: desde + 999 });
        if (r.error) return;
        for (const x of r.rows) { k.add(x.id); if (x.client_id) cl.add(x.client_id); }
        if (r.rows.length < 1000) break;
      }
      if (vivo) setMias({ k, cl });
    })();
    return () => { vivo = false; };
  }, [esVendedor, token]);
  const primer = (c) => esVendedor && !!mias && c.m.tab !== "perdidos" && !(c.contact_id && mias.k.has(c.contact_id)) && !(c.id && mias.cl.has(c.id));
  const firma = String(perfil?.apodo || "").trim() || String(perfil?.nombre || "").trim().split(/\s+/)[0] || "";
  const mensajePara = (c) => (primer(c) ? mensajePrimerContacto({ clave: c.clave, pila: pilaDe(c), vendedor: firma, hablaba: !!c.last_msg_at || !!c.uq?.enviada, producto: c.extra?.producto || "", coti: c.m.tab === "cotizaciones", base: mensajeDe(c), vuelta: n(c.contactos) }) : mensajeDe(c));

  const hoy = hoyAR();
  const { por, cuenta, hechos } = useMemo(() => armarCola(rows, hoy), [rows, hoy]);
  const busca = q.trim().toLowerCase();
  const filtrar = (l) => (busca ? l.filter((c) => `${nombreDe(c)} ${c.company_name || ""} ${c.client_code || ""} ${c.phone || ""} ${c.whatsapp || ""}`.toLowerCase().includes(busca)) : l);
  const todos = filtrar(por[tab] || []);
  const partido = tab !== "hoy" && tab !== "perdidos";
  const tocan = partido ? todos.filter((c) => c.m.toca) : todos;
  const descansan = partido ? todos.filter((c) => !c.m.toca) : [];
  const parchar = (clave, patch) => setRows((p) => p.map((x) => (x.clave === clave ? { ...x, ...(typeof patch === "function" ? patch(x) : patch) } : x)));

  // ── Registrar un contacto (cliente o lead). Mueve sola a la persona de solapa. ──
  const registrar = async (c, outcome, { note = "", next = null, channel = "nota", motivo = null } = {}) => {
    const now = new Date().toISOString();
    const reactiva = outcome === "reactivar";
    const r = await dq("client_followups", { method: "POST", token, body: { client_id: c.id || null, contact_id: c.id ? null : c.contact_id, channel, outcome: reactiva ? "nota" : outcome, note: reactiva ? (note || "Vuelve a seguimiento") : (note || null), next_at: next || null, motivo } });
    if (r && !Array.isArray(r) && r.code) { toast(`No se pudo guardar: ${r.message || r.code}`, "error"); return false; }
    // Una nota suelta no cambia el estado ni la fecha agendada.
    const soloNota = outcome === "nota";
    const estado = soloNota ? c.followup_status : ESTADO[outcome] || c.followup_status || "sin_contacto";
    const proximo = soloNota ? c.followup_next_at || null : next || null;
    const local = { followup_status: estado, followup_next_at: proximo };
    if (c.id) {
      const patch = { followup_status: estado, followup_next_at: proximo };
      if (channel !== "nota") { patch.last_followup_at = now; local.last_followup_at = now; }
      if (reactiva) { patch.marketing_opt_out = false; local.marketing_opt_out = false; }
      await dq("clients", { method: "PATCH", token, filters: `?id=eq.${c.id}`, body: patch });
    }
    if (c.contact_id) {
      const patch = { next_contact_at: proximo, updated_at: now };
      if (!c.id) patch.followup_status = estado;
      if (motivo) patch.lost_reason = motivo;
      if (reactiva && c.stage === "perdido") { patch.stage = "hablando"; patch.stage_manual = false; local.stage = "hablando"; }
      await dq("crm_contacts", { method: "PATCH", token, filters: `?id=eq.${c.contact_id}`, body: patch });
    }
    parchar(c.clave, (x) => ({ ...local, contactos: n(x.contactos) + 1, ultimo_contacto_at: now, ultimo_outcome: reactiva ? "nota" : outcome, ultimo_note: note || x.ultimo_note,
      ...(outcome === "enviado" || outcome === "sin_respuesta" ? { intentos_sin_respuesta: n(x.intentos_sin_respuesta) + 1 } : ["respondio", "va_a_importar", "mas_adelante", "no_interesado"].includes(outcome) ? { intentos_sin_respuesta: 0 } : {}),
      ...(outcome === "no_contactar" ? { no_contactar_at: now, no_contactar_nota: note || null } : reactiva ? { no_contactar_at: null, no_contactar_nota: null } : {}) }));
    setHist((h) => (h[c.clave] ? { ...h, [c.clave]: [{ id: "tmp" + now, created_at: now, channel, outcome: reactiva ? "nota" : outcome, note: reactiva ? (note || "Vuelve a seguimiento") : note, next_at: next }, ...h[c.clave]] } : h));
    return true;
  };

  const textoDe = (c) => (borr[c.clave] ?? mensajePara(c)).trim();
  const escribir = async (c) => {
    const t = textoDe(c);
    // Lo que hay que contestar se contesta en el chat, con la conversación a la vista.
    if (c.m.contestar && c.contact_id && ir && !primer(c)) { ir("chats", { id: c.contact_id, borrador: t }); return; }
    const num = waNum(c); if (!num) { toast("No tiene WhatsApp cargado", "warn"); return; }
    window.open(`https://wa.me/${num}${t ? `?text=${encodeURIComponent(t)}` : ""}`, "_blank", "noopener");
    setAbierto(null); setAcc(null);
    await registrar(c, "enviado", { channel: "whatsapp" });
  };
  const copiar = async (c) => { try { await navigator.clipboard.writeText(textoDe(c)); toast("Copiado"); } catch {} };
  const guardarAcc = async (c, extra = {}) => {
    const a = { ...acc, ...extra }; let ok = false;
    if (a.tipo === "volver") { if (!a.next) { toast("Elegí la fecha", "warn"); return; } ok = await registrar(c, "mas_adelante", { note: a.note, next: a.next }); if (ok) toast(`Vuelve el ${fechaDM(a.next)}`, "success"); }
    else if (a.tipo === "nota") { if (!String(a.note || "").trim()) { toast("Escribí la nota", "warn"); return; } ok = await registrar(c, "nota", { note: a.note }); if (ok) toast("Nota guardada", "success"); }
    else if (a.tipo === "perdido") { ok = await registrar(c, "no_interesado", { note: `Perdido · ${a.motivo}`, motivo: a.motivo }); if (ok) toast(`${nombreDe(c) || "Persona"}: perdido por ${String(a.motivo).toLowerCase()}`, "success"); }
    else if (a.tipo === "nc") { ok = await registrar(c, "no_contactar", {}); if (ok) toast(`${nombreDe(c) || "Persona"}: no se le escribe más`, "success"); }
    if (ok) { setAcc(null); if (a.tipo !== "nota") setAbierto(null); }
  };
  const reactivar = async (c) => { const ok = await registrar(c, "reactivar", {}); if (ok) toast(`${nombreDe(c) || "Persona"} vuelve al seguimiento`, "success"); };

  const abrir = async (c) => {
    if (abierto === c.clave) return;
    setAbierto(c.clave); setAcc(null);
    if (!hist[c.clave]) { const f = [c.id ? `client_id.eq.${c.id}` : null, c.contact_id ? `contact_id.eq.${c.contact_id}` : null].filter(Boolean).join(","); dq("client_followups", { token, filters: `?or=(${f})&select=id,created_at,channel,outcome,note,next_at&order=created_at.desc&limit=6` }).then((r) => setHist((h) => ({ ...h, [c.clave]: Array.isArray(r) ? r : [] }))); }
    if (c.contact_id && c.last_msg_at && !chat[c.clave]) dq("crm_messages", { token, filters: `?contact_id=eq.${c.contact_id}&deleted=is.false&type=neq.reaction&select=direction,type,text,ts&order=ts.desc&limit=4` }).then((r) => setChat((h) => ({ ...h, [c.clave]: Array.isArray(r) ? r.reverse() : [] })));
  };
  const analizar = async (c) => {
    setAnalizando(c.clave);
    const r = await api("/api/cron/crm-analisis", { clave: c.clave });
    setAnalizando(null);
    if (!r.ok) { toast(r.error || "No se pudo analizar", "error"); return; }
    setBorr((b) => { const x = { ...b }; delete x[c.clave]; return x; });
    parchar(c.clave, (x) => ({ ...r.analisis, analisis_error: null, quien_ef: x.quien_manual || r.analisis.quien }));
  };
  const alternar = (c, tipo) => setAcc((a) => (a && a.clave === c.clave && a.tipo === tipo ? null : { clave: c.clave, tipo, note: "", next: "" }));

  const detalle = (c) => {
    const a = acc && acc.clave === c.clave ? acc : null;
    const { sabe, falta, freno } = etiquetasDe(c);
    const msgs = chat[c.clave]; const h = hist[c.clave]; const pila = pilaDe(c) || "Cliente";
    const perdido = c.m.tab === "perdidos"; const curso = enCurso(c);
    return <div className="sg-det" onClick={(e) => e.stopPropagation()}>
      <div>
        {!perdido && <>
          <div className="sg-lb"><span>{c.m.contestar ? "Respuesta sugerida" : "Mensaje listo"}</span>{textoDe(c) && <button type="button" className="sg-lk" onClick={() => copiar(c)}>Copiar</button>}</div>
          <textarea className="sg-msg" data-enter-libre="1" value={borr[c.clave] ?? mensajePara(c)} onChange={(e) => setBorr((b) => ({ ...b, [c.clave]: e.target.value }))} placeholder={c.m.contestar ? "Abrí el chat para contestarle" : "Escribí el mensaje"} />
        </>}
        <div className="sg-acts" style={perdido ? { marginTop: 0 } : null}>
          {c.contact_id && c.last_msg_at && ir && <button type="button" className="sg-act" onClick={() => ir("chats", { id: c.contact_id })}>Abrir el chat</button>}
          {c.contact_id && c.last_msg_at && !perdido && <button type="button" className="sg-act" onClick={() => (ir ? ir("calculadora", { cotizar: c.contact_id }) : window.open(`/crm?p=calculadora#cotizar=${c.contact_id}`, "_blank", "noopener"))}>Cotizar</button>}
          {!perdido && <button type="button" className={`sg-act${a?.tipo === "volver" ? " on" : ""}`} onClick={() => alternar(c, "volver")}>Volver el…</button>}
          <button type="button" className={`sg-act${a?.tipo === "nota" ? " on" : ""}`} onClick={() => alternar(c, "nota")}>Nota</button>
          {!perdido && <button type="button" className={`sg-act r${a?.tipo === "perdido" ? " on" : ""}`} onClick={() => alternar(c, "perdido")}>Perdido</button>}
          {!c.m.nc && <button type="button" className="sg-act s" onClick={() => alternar(c, "nc")}>No contactar</button>}
        </div>
        {a?.tipo === "volver" && <div className="sg-form">
          <div style={{ flex: "0 0 170px" }}><DatePicker value={a.next || ""} onChange={(v) => setAcc((p) => ({ ...p, next: v }))} placeholder="Fecha" small /></div>
          <input className="sg-in" value={a.note} onChange={(e) => setAcc((p) => ({ ...p, note: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") guardarAcc(c); }} placeholder="En qué quedaron" />
          <button type="button" className="sg-btn" style={{ padding: "0 16px" }} onClick={() => guardarAcc(c)}>Guardar</button>
        </div>}
        {a?.tipo === "nota" && <div className="sg-form">
          <input className="sg-in" autoFocus value={a.note} onChange={(e) => setAcc((p) => ({ ...p, note: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") guardarAcc(c); }} placeholder="Nota" />
          <button type="button" className="sg-btn" style={{ padding: "0 16px" }} onClick={() => guardarAcc(c)}>Guardar</button>
        </div>}
        {a?.tipo === "perdido" && <div className="sg-form">{MOTIVOS_PERDIDA.map((mo) => <button key={mo} type="button" className="sg-act r" onClick={() => guardarAcc(c, { motivo: mo })}>{mo}</button>)}</div>}
        {a?.tipo === "nc" && <div className="sg-form"><span style={{ flex: 1, fontSize: 12.5, color: C.sub }}>No se le escribe nunca más.</span><button type="button" className="sg-act r" onClick={() => guardarAcc(c)}>Confirmar</button><button type="button" className="sg-act" onClick={() => setAcc(null)}>Cancelar</button></div>}
        {h && h.length > 0 && <div style={{ marginTop: 18 }}>
          <div className="sg-lb"><span>Contactos anteriores</span></div>
          <div className="sg-chat">{h.slice(0, 4).map((f) => <div key={f.id}><b>{diaMes(f.created_at)}</b> · {OUT_LBL[f.outcome] || f.outcome || ""}{f.note && !/^Perdido · /.test(f.note) ? ` · ${f.note}` : f.note ? ` · ${f.note.replace("Perdido · ", "")}` : ""}{f.next_at ? ` · volver el ${fechaDM(f.next_at)}` : ""}</div>)}</div>
        </div>}
      </div>
      <div>
        <div className="sg-lb"><span>Lo que se sabe</span></div>
        <div className="sg-chips">
          {sabe.map((t, i) => <span key={`s${i}`} className={`sg-chip${t === "Sin registrar" ? " n" : ""}`}>{t}</span>)}
          {falta.map((t, i) => <span key={`f${i}`} className="sg-chip f">{t}</span>)}
          {freno.map((t, i) => <span key={`x${i}`} className="sg-chip x">{t}</span>)}
          {curso.length > 0 && <span className="sg-chip n">En curso: {curso.join(" · ")}</span>}
        </div>
        {c.contact_id && c.last_msg_at && <div style={{ marginTop: 16 }}>
          <div className="sg-lb"><span>Último del chat</span></div>
          <div className="sg-chat">{!msgs ? "Cargando…" : msgs.length === 0 ? "Sin mensajes guardados." : msgs.map((m, i) => <div key={i}><b>{m.direction === "out" ? "Vos" : pila}, {diaMes(m.ts)}:</b> {String(m.text || VISTA[m.type] || "").slice(0, 220)}</div>)}</div>
        </div>}
        <div style={{ marginTop: 16 }}>
          <div className="sg-lb"><span>Análisis{c.analizado_at && c.lectura ? ` · ${diasTxt(dias(c.analizado_at))}` : ""}</span><button type="button" className="sg-lk" disabled={analizando === c.clave} onClick={() => analizar(c)}>{analizando === c.clave ? "Analizando…" : c.lectura ? "Analizar de nuevo" : "Analizar"}</button></div>
          <p className="sg-txt">{c.lectura || (c.analisis_error ? "No se pudo analizar." : "Todavía sin análisis.")}</p>
        </div>
      </div>
    </div>;
  };

  const fila = (c) => {
    const m = c.m; const open = abierto === c.clave; const color = COLOR_SOLAPA[m.tab];
    const tel = waNum(c) ? fmtTel(waNum(c)) : "sin WhatsApp";
    const boton = m.tab === "perdidos" ? <button type="button" className="sg-btn g" onClick={(e) => { e.stopPropagation(); reactivar(c); }}>Reactivar</button>
      : m.toca ? <button type="button" className="sg-btn" onClick={(e) => { e.stopPropagation(); escribir(c); }}>{m.contestar ? "Contestar" : "Escribir"}</button>
        : <div className="sg-zz">{m.vuelve && m.vuelve > hoy ? `vuelve el ${fechaDM(m.vuelve)}` : "descansa"}</div>;
    return <div key={c.clave} className={`sg-row${open ? " on" : ""}${!m.toca && m.tab !== "perdidos" ? " zz" : ""}`} style={{ "--c": color }} onClick={() => (open ? setAbierto(null) : abrir(c))}>
      <div className="sg-c1"><div className="sg-n">{nombreDe(c) || tel}{c.unread > 0 && <span style={{ display: "inline-block", width: 7, height: 7, marginLeft: 7, borderRadius: "50%", background: "#ef4444", verticalAlign: "middle" }} />}</div><div className="sg-s">{c.client_code || "sin registrar"} · {tel}</div></div>
      <div><div className="sg-m">{m.etiqueta}</div>{m.detalle && <div className="sg-d">{m.detalle}</div>}</div>
      <div className="sg-q">{m.hacer}{m.sub && <small>{m.sub}</small>}</div>
      <div className="sg-p">{(() => { const e = enJuego(c); return e ? <span title={e.total ? `${m.montoTxt === "cotización" ? "Cotización" : "Facturado por importación"}: USD ${fmtUsd(e.total)}` : undefined}>{e.est ? "≈ " : ""}USD {fmtUsd(Math.round(e.v))}<small>{e.t}</small></span> : celu ? null : <span style={{ color: C.mute, fontWeight: 500 }}>—</span>; })()}</div>
      {boton}
      {open && detalle(c)}
    </div>;
  };

  const total = hechos + cuenta.hoy; const avance = total > 0 ? Math.round((hechos / total) * 100) : 0;
  const esperan = cuenta.sin_contestar;
  return <div>
    <style>{CSS}</style>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14, flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 300px", minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: celu ? 20 : 22, fontWeight: 800, color: C.txt, letterSpacing: "-0.01em" }}>Seguimiento</h1>
        <p style={{ margin: "7px 0 11px", fontSize: 13.5, color: C.sub, lineHeight: 1.5 }}>
          {lo ? "Cargando…" : <>Hoy tenés <b style={{ color: C.txt }}>{cuenta.hoy} para escribir</b> · ya hiciste <b style={{ color: C.txt }}>{hechos}</b>{esperan > 0 && <> · <b style={{ color: "#fca5a5" }}>{esperan}</b> {esperan === 1 ? "espera" : "esperan"} respuesta tuya</>}</>}
        </p>
        <div style={{ height: 6, maxWidth: 520, borderRadius: 6, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}><div style={{ height: "100%", width: `${avance}%`, borderRadius: 6, background: "linear-gradient(90deg,#C9A46A,#E8D098)", transition: "width .4s ease" }} /></div>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", width: celu ? "100%" : "auto" }}>
        <input className="sg-bus" data-enter-libre="1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" />
        <button type="button" className="sg-act" title="Actualizar" onClick={cargar} disabled={lo} style={{ height: 36, flexShrink: 0 }}>Actualizar</button>
      </div>
    </div>

    <div className="sg-tabs">{SOLAPAS.map((s) => <button key={s.k} type="button" className={`sg-tab${tab === s.k ? " on" : ""}`} style={{ "--c": s.c }} onClick={() => setTab(s.k)}>{s.k !== "hoy" && <i />}{s.l}{!lo && cuenta[s.k] > 0 && <b>{cuenta[s.k]}</b>}</button>)}</div>
    {err && <div style={{ padding: "12px 16px", marginBottom: 14, borderRadius: 10, background: "rgba(248,113,113,0.1)", border: "1px solid rgba(248,113,113,0.3)", color: "#f87171", fontSize: 13 }}>{err}</div>}

    {lo ? <div style={{ padding: "50px 0", textAlign: "center", color: C.mute, fontSize: 13 }}>Cargando…</div> : <>
      {tocan.length > 0 && <div className="sg-head"><span>Quién</span><span>{tab === "perdidos" ? "Por qué" : "Por qué hoy"}</span><span>Qué hacer</span><span style={{ textAlign: "right" }}>En juego</span><span /></div>}
      {tocan.slice(0, ver).map(fila)}
      {tocan.length === 0 && <div style={{ padding: "46px 0 30px", textAlign: "center", color: C.sub, fontSize: 13.5 }}>{busca ? "Nadie con ese nombre en esta solapa." : tab === "hoy" ? "Listo por hoy: no queda nadie para escribir." : tab === "perdidos" ? "Nadie marcado como perdido." : "Nadie para escribir hoy por este motivo."}</div>}
      {tocan.length > ver && <button type="button" className="sg-mas" onClick={() => setVer((v) => v + TANDA)}>Ver {Math.min(TANDA, tocan.length - ver)} más · quedan {tocan.length - ver}</button>}
      {descansan.length > 0 && <>
        <div className="sg-sep"><button type="button" className="sg-lk" onClick={() => setVerZz((v) => !v)}>{verZz ? "Ocultar" : "Ver"} los {descansan.length} que descansan</button></div>
        {verZz && descansan.slice(0, 200).map(fila)}
      </>}
    </>}
  </div>;
}

export function SeguimientoPanel({ token, ir, perfil }) {
  return <SeguimientoPanelBase token={token} ir={ir} perfil={perfil} />;
}
