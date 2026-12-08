// lib/crm-seguimiento.js — reglas del seguimiento comercial (23/11/2026). Las usan Contactos y
// Seguimiento del CRM sobre las filas de crm_personas(): una fila por cliente (con su chat, si lo
// tiene) o por lead que escribió y no se registró. Funciones puras: no leen ni escriben nada.
//
// Reglas (las del seguimiento v3 del 27/10/2026, ahora con el chat adentro):
//  - Los clientes de MyBox (operan u operaron allá) quedan afuera de todo el seguimiento.
//  - Quien tiene algo en curso (op abierta, marítimo, bultos sin importación, reclamo) no se contacta.
//  - "Importó" se mide por la entrega y cuenta lo marítimo. Quien importó alguna vez es "importó".
//  - Descansos: 21 días desde el último contacto (un chat cuenta), 2 intentos sin respuesta → 90 días,
//    "no le interesa" → 120 días.
//  - El seguimiento es para retomar a quien está quieto (26/11/2026): con quien se habló por WhatsApp
//    en estos días no se lista (eso se sigue en Chats). Un cliente descansa 21 días desde el último
//    mensaje del chat; un lead que todavía no se registró, 3.
// Los mismos descansos están en la base para la IA (crm_personas_v.ia_apto): si cambia uno, cambia el otro.

export const n = (v) => Number(v || 0);
export const dias = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null);
export const diasTxt = (d) => (d == null ? "" : d <= 0 ? "hoy" : d === 1 ? "ayer" : d < 30 ? `hace ${d} días` : d < 60 ? "hace un mes" : d < 365 ? `hace ${Math.round(d / 30)} meses` : `hace ${Math.round((d / 365) * 10) / 10} años`);
export const fechaDM = (iso) => { if (!iso) return ""; const [, m, d] = String(iso).slice(0, 10).split("-"); return `${d}/${m}`; };
export const fmtUsd = (v) => Number(v || 0).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
export const waNum = (c) => String(c.phone || c.whatsapp || "").replace(/[^0-9]/g, "");
export const canalTxt = (c) => (/mar/i.test(String(c || "")) ? "por marítimo" : /a[ée]r|courier/i.test(String(c || "")) ? "por aéreo" : "");
export const maxF = (...fs) => fs.filter(Boolean).reduce((a, b) => (!a ? b : new Date(a) > new Date(b) ? a : b), null);
export const nombreDe = (c) => [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || c.company_name || c.wa_name || "";
export const esLead = (c) => !c.id;

export const enCurso = (c) => {
  const l = [];
  if (n(c.ops_activas) > 0) l.push(`${c.ops_activas} operaci${n(c.ops_activas) === 1 ? "ón" : "ones"} abierta${n(c.ops_activas) === 1 ? "" : "s"}${c.ultima_op_code ? ` (${c.ultima_op_code})` : ""}`);
  if (n(c.mar_activos) > 0) l.push(`${c.mar_activos} marítimo${n(c.mar_activos) === 1 ? "" : "s"} en curso`);
  if (n(c.bultos_sin_op) > 0) l.push(`${c.bultos_sin_op} bulto${n(c.bultos_sin_op) === 1 ? "" : "s"} en depósito`);
  if (n(c.claims_pendientes) > 0) l.push("reclamo de depósito pendiente");
  return l;
};
export const importaciones = (c) => n(c.ops_cerradas) + (c.mar_ultima_fecha ? Math.max(0, n(c.mar_total) - n(c.mar_activos)) : 0);
export const ultimaImp = (c) => maxF(c.ultima_op_cierre, c.mar_ultima_fecha) || (n(c.ops_cerradas) > 0 ? c.ultima_op_fecha : null);
export const cotizoDespues = (c) => !!c.ultima_quote_fecha && (!ultimaImp(c) || new Date(c.ultima_quote_fecha) > new Date(ultimaImp(c)));
// ¿Escribió por WhatsApp y quedó sin contestar? (hasta un mes: después ya no es una charla abierta)
export const sinContestar = (c) => !!c.last_in_at && (!c.last_out_at || new Date(c.last_in_at) > new Date(c.last_out_at)) && dias(c.last_in_at) <= 30;
// Último contacto de cualquier tipo: lo que se registró en seguimiento o el último mensaje del chat.
export const ultimoToque = (c) => maxF(c.last_followup_at, c.ultimo_contacto_at, c.last_msg_at);

// Un grupo por persona.
export function clasificar(c) {
  // Quien opera u operó con MyBox no entra en el seguimiento de Argencargo (27/11/2026): no está en
  // ninguna solapa. Lo marca la base (crm_personas_v.es_mybox, cruce por teléfono o mail).
  if (c.es_mybox) return "mybox";
  if (c.followup_status === "no_contactar" || c.marketing_opt_out || c.stage === "perdido") return "no_contactar";
  if (enCurso(c).length) return "en_curso";
  // Proveedores, agentes y conocidos escriben al mismo número: el análisis los marca y quedan afuera.
  if (esLead(c) && c.temperatura === "no_cliente") return "no_cliente";
  if (esLead(c)) return "leads";
  if (importaciones(c) > 0) { const d = dias(ultimaImp(c)); return d != null && d < 30 ? "reciente" : "importaron"; }
  if (n(c.quotes_total) > 0) return "cotizaron";
  return "nunca";
}

// ¿Conviene escribirle hoy? si · espera · no, con el motivo en una frase.
export function semaforo(c, s, hoy) {
  const toque = ultimoToque(c);
  const dc = dias(toque);
  const porChat = !!c.last_msg_at && toque === c.last_msg_at;
  const dq = dias(c.ultima_quote_fecha), dImp = dias(ultimaImp(c)), imps = importaciones(c);
  const sinResp = n(c.intentos_sin_respuesta);
  if (s === "no_contactar") return { k: "no", t: c.marketing_opt_out ? "Se dio de baja de los mensajes" : c.stage === "perdido" && c.followup_status !== "no_contactar" ? "Marcado como perdido" : `No contactar${c.no_contactar_at ? ` desde el ${fechaDM(c.no_contactar_at)}` : ""}${c.no_contactar_nota ? ` · ${c.no_contactar_nota}` : ""}` };
  if (s === "no_cliente") return { k: "no", t: "No es un cliente" };
  if (s === "mybox") return { k: "no", t: `Cliente de MyBox${n(c.mybox_ops) > 0 ? ` · ${c.mybox_ops} operaci${n(c.mybox_ops) === 1 ? "ón" : "ones"} allá` : ""}` };
  if (s === "en_curso") return { k: "no", t: `Tiene algo en curso: ${enCurso(c).join(" · ")}` };
  if (s === "reciente") return { k: "no", t: `Importó ${diasTxt(dImp)} · dejalo tranquilo hasta el mes` };
  if (!waNum(c)) return { k: "no", t: "Sin WhatsApp cargado" };
  // Con quien se está hablando no hay seguimiento que hacer: la charla sigue en Chats.
  const descanso = s === "leads" ? 3 : 21;
  if (porChat && dc < descanso) return { k: "espera", t: `Hablaron por WhatsApp ${diasTxt(dc)}` };
  if (c.followup_next_at && c.followup_next_at > hoy) return { k: "espera", t: `Agendado para el ${fechaDM(c.followup_next_at)}` };
  if (c.followup_status === "no_interesado" && dc != null && dc < 120) return { k: "espera", t: `Dijo que no le interesa ${diasTxt(dc)} · se retoma a los 4 meses` };
  if (sinResp >= 2 && dc != null && dc < 90) return { k: "espera", t: `Ya le escribiste ${sinResp} veces sin respuesta · se retoma en ${90 - dc} días` };
  if (dc != null && dc < descanso) return { k: "espera", t: porChat ? `Hablaron por WhatsApp ${diasTxt(dc)}` : `Le escribiste ${diasTxt(dc)}${c.ultimo_outcome === "sin_respuesta" || c.ultimo_outcome === "enviado" ? " · esperando respuesta" : c.ultimo_outcome === "respondio" ? " y te respondió" : ""}` };
  if (c.followup_next_at && c.followup_next_at <= hoy) return { k: "si", t: `Quedaste en volver a escribirle el ${fechaDM(c.followup_next_at)}`, urgente: true };
  if (sinContestar(c)) return { k: "si", t: `Te escribió ${diasTxt(dias(c.last_in_at))} y quedó sin contestar`, pendiente: true };
  if (s === "leads") return { k: "si", t: `Escribió ${diasTxt(dias(c.created_at))} y no se registró${c.last_msg_at ? ` · último chat ${diasTxt(dias(c.last_msg_at))}` : ""}` };
  if (s === "importaron") {
    const cad = n(c.cadencia_dias); const rec = imps >= 2 && cad >= 7 ? ` · suele volver cada ~${Math.round(cad)} días${dImp > cad * 1.3 ? ", ya se pasó" : ""}` : "";
    const cot = cotizoDespues(c) && dq <= 180 ? ` · cotizó de nuevo ${diasTxt(dq)} (USD ${fmtUsd(c.ultima_quote_total)}) y no la trajo` : "";
    if (dImp != null && dImp < 45 && !cot) return { k: "espera", t: `Importó ${diasTxt(dImp)} · todavía es pronto` };
    return { k: "si", t: `${imps} importaci${imps === 1 ? "ón" : "ones"}, la última entregada ${diasTxt(dImp)}${rec}${cot}` };
  }
  if (s === "cotizaron") return { k: dq > 365 ? "espera" : "si", t: `Cotizó ${canalTxt(c.ultima_quote_canal)} ${diasTxt(dq)} (USD ${fmtUsd(c.ultima_quote_total)}) y nunca importó${n(c.quotes_total) > 1 ? ` · ${c.quotes_total} cotizaciones` : ""}${dq > 365 ? " · muy viejo" : ""}` };
  if (dc != null && dc < 45) return { k: "espera", t: `Contactado ${diasTxt(dc)}, sin novedades` };
  return { k: "si", t: `Registrado ${diasTxt(dias(c.created_at))}, nunca cotizó` };
}

// Temperatura: la del análisis de la IA; mientras no lo tiene, una estimación por los datos.
export const TEMP = { caliente: { l: "Caliente", c: "#fb7185" }, tibio: { l: "Tibio", c: "#fbbf24" }, frio: { l: "Frío", c: "#7dd3fc" }, no_cliente: { l: "No es cliente", c: "#94a3b8" } };
export function temperatura(c, s) {
  if (TEMP[c.temperatura]) return c.temperatura;
  if (sinContestar(c)) return "caliente";
  if (s === "leads") return dias(c.last_msg_at) <= 14 ? "tibio" : "frio";
  if (s === "importaron" || s === "reciente" || s === "en_curso") return "tibio";
  if (s === "cotizaron") return dias(c.ultima_quote_fecha) <= 45 ? "tibio" : "frio";
  return "frio";
}

// Quién la lleva: la IA solo a los fríos sin nada puntual para retomar; una charla sin contestar o
// una fecha agendada siempre es de una persona.
export function lleva(c) {
  if (sinContestar(c) || c.followup_next_at || c.temperatura === "no_cliente") return "humano";
  return c.quien_ef === "ia" ? "ia" : "humano";
}

// Prioridad (0-100) dentro de lo que conviene escribir hoy.
export function prioridad(c, s, sem, hoy) {
  if (sem.k !== "si") return -1;
  if (sem.urgente) return 100;
  const castigo = Math.min(25, n(c.intentos_sin_respuesta) * 10) - (sem.pendiente ? 20 : 0);
  const calor = c.temperatura === "caliente" ? 18 : c.temperatura === "tibio" ? 8 : 0;
  if (s === "importaron") {
    const imps = importaciones(c); const dImp = dias(ultimaImp(c)) || 0; const cad = n(c.cadencia_dias);
    const valor = Math.min(20, Math.log10(1 + n(c.facturado_usd)) * 4); const rep = imps >= 3 ? 10 : imps === 2 ? 6 : 0;
    const atraso = cad >= 7 ? Math.min(15, Math.max(0, (dImp - cad) / cad) * 10) : Math.min(10, dImp / 30);
    const cot = cotizoDespues(c) && (dias(c.ultima_quote_fecha) || 999) <= 60 ? 12 : 0;
    return 50 + valor + rep + atraso + cot + calor - castigo;
  }
  if (s === "cotizaron") { const dq = dias(c.ultima_quote_fecha) || 0; const rec = dq <= 14 ? 25 : dq <= 45 ? 15 : dq <= 90 ? 8 : dq <= 180 ? 3 : 0; const valor = Math.min(8, Math.log10(1 + n(c.ultima_quote_total)) * 2); return 40 + rec + valor + calor - castigo; }
  if (s === "leads") { const dm = dias(c.last_msg_at) ?? 999; return 45 + (dm <= 7 ? 20 : dm <= 30 ? 10 : 0) + calor - castigo; }
  const dr = dias(c.created_at) || 0; return 10 + (dr <= 30 ? 10 : dr <= 90 ? 4 : 0) + calor - castigo;
}

// Todo junto: la fila con su grupo, semáforo, temperatura, prioridad y quién la lleva.
export function enriquecer(c, hoy) {
  const seg = clasificar(c); const sem = semaforo(c, seg, hoy);
  return { ...c, seg, sem, temp: temperatura(c, seg), prio: prioridad(c, seg, sem, hoy), lleva: lleva(c) };
}

// Qué está haciendo la IA con esta persona, en una frase.
export function estadoIa(c) {
  if (c.ia_ultimo_estado === "respondio") return `Le contestó a la IA ${diasTxt(dias(c.last_in_at || c.ia_ultimo_at))}`;
  if (c.ia_apto) return n(c.ia_enviados) > 0 ? `La IA le escribió ${diasTxt(dias(c.ia_ultimo_at))} sin respuesta · le vuelve a escribir` : "En la fila";
  if (c.ia_ultimo_at) return `La IA le escribió ${diasTxt(dias(c.ia_ultimo_at))} · sin respuesta${n(c.ia_enviados) >= 3 ? " · no insiste más" : ""}`;
  return c.sem?.t || "";
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// Seguimiento v4 (08/12/2026) — la cola del vendedor. Cada persona cae en UNA solapa, por el motivo
// más fuerte que hay para escribirle, y cada motivo trae su propio descanso:
//   sin_contestar → el cliente escribió último y espera algo (lo dice el análisis; si todavía no hay,
//                   se descarta solo lo que cierra la charla: "gracias", "dale", un emoji).
//   quedamos      → hay una fecha para volver: la que se agendó a mano o la que la IA sacó del chat
//                   ("cobro el 10 y arranco"). Se cumple sola cuando se le escribe ese día o después.
//   cotizaciones  → cotización de los últimos 30 días que no se convirtió. La que armó solo en el
//                   portal toca en el momento; la que se le mandó, a los 2 días sin respuesta. Entre
//                   intento e intento, 3 días. Al tercero sin respuesta pasa a dormidos.
//   nuevos        → escribió o se registró en el último mes y todavía no cotizó: 2, 4 y 7 días.
//   recompra      → ya importó. A los 3 días de la entrega se le pregunta cómo llegó; después, cuando
//                   se pasa de su ritmo o a los 45 días, con 21 de descanso entre mensajes.
//   dormidos      → el resto: cotizó hace más de un mes, nunca cotizó, importó hace más de 6 meses o
//                   se le escribió 3 veces sin respuesta. 45 días de descanso (90 con 2 intentos).
//   perdidos      → no contactar, perdido, o dijo que no le interesa (vuelve a dormidos a los 4 meses).
// Quien tiene algo en curso queda afuera, salvo que haya escrito o tenga una fecha agendada.
// "Para hoy" = todo lo que toca de las cuatro primeras + los mejores de recompra y de dormidos.
const DIA_MS = 86400000;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const fechaAR = (iso) => (iso ? new Date(new Date(iso).getTime() - 3 * 3600e3).toISOString().slice(0, 10) : null);
const sumarDias = (iso, d) => (iso ? new Date(new Date(iso).getTime() + d * DIA_MS - 3 * 3600e3).toISOString().slice(0, 10) : null);
export const haceTxt = (iso) => { if (!iso) return ""; const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000); return m < 60 ? `hace ${Math.max(1, m)} min` : m < 1440 ? `hace ${Math.floor(m / 60)} h` : diasTxt(Math.floor(m / 1440)); };
const corto = (s, k = 110) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > k ? `${t.slice(0, k - 1).trimEnd()}…` : t; };
const veces = (k) => `${k}.º intento`;

export const SOLAPAS = [
  { k: "hoy", l: "Para hoy", c: "#E8D098" },
  { k: "sin_contestar", l: "Sin contestar", c: "#f87171" },
  { k: "quedamos", l: "Quedamos en algo", c: "#E8D098" },
  { k: "cotizaciones", l: "Cotizaciones abiertas", c: "#8CC8F5" },
  { k: "nuevos", l: "Nuevos", c: "#6ee7b7" },
  { k: "recompra", l: "Recompra", c: "#c4b5fd" },
  { k: "dormidos", l: "Dormidos", c: "#94a3b8" },
  { k: "perdidos", l: "Perdidos", c: "#64748b" },
];
export const COLOR_SOLAPA = Object.fromEntries(SOLAPAS.map((s) => [s.k, s.c]));
// Cuántos de cada solapa entran por día en "Para hoy" (sin contestar y quedamos entran todos; de
// recompra, además, todos los recién entregados). El resto queda en su solapa, por prioridad.
export const RACION = { cotizaciones: 30, nuevos: 40, recompra: 10, dormidos: 10 };
export const MOTIVOS_PERDIDA = ["Precio", "Tiempos", "No confía", "Ya trae con otro", "No era para nosotros", "No contesta"];

// ¿El último mensaje del cliente espera algo? El análisis lo dice si ya leyó ese mensaje.
const CIERRA = /^((muchas |mil )?gracias+|dale+|ok(ey|a|is)?|oka+|listo+|perfecto+|genial+|buen[ií]simo|b[áa]rbaro|joya+|de una|excelente|igualmente|abrazo|saludos|buen finde|👍|🙏|👌|🙌|💪|😊|🤝|❤️|[\s!.,])+$/iu;
export function esperaRespuesta(c) {
  if (!sinContestar(c)) return false;
  const x = c.extra;
  if (x && typeof x.espera === "boolean" && c.analizado_at && new Date(c.analizado_at) >= new Date(c.last_in_at)) return x.espera;
  return !CIERRA.test(String(c.last_preview || "").trim());
}
// Lo último que salió de acá: un WhatsApp nuestro o un contacto registrado en el panel (no una nota).
export const nuestroToque = (c) => maxF(c.last_out_at, c.last_followup_at, ["enviado", "sin_respuesta", "respondio", "va_a_importar", "mas_adelante"].includes(c.ultimo_outcome) ? c.ultimo_contacto_at : null);
// La fecha en la que se quedó en volver: la agendada a mano gana; si no, la que leyó la IA en el chat.
export function compromisoDe(c, hoy) {
  const nuestro = fechaAR(nuestroToque(c));
  const hecho = (f) => f <= hoy && !!nuestro && nuestro >= f;
  if (c.followup_next_at) { const f = String(c.followup_next_at).slice(0, 10); if (!hecho(f)) return { fecha: f, texto: c.ultimo_note || "", manual: true }; }
  const x = c.extra;
  if (x && x.compromiso && /^\d{4}-\d{2}-\d{2}$/.test(String(x.compromiso_fecha || ""))) {
    const f = x.compromiso_fecha;
    // Un compromiso de hace más de tres semanas ya no es una cita: la persona vuelve a su solapa.
    if (!hecho(f) && f >= sumarDias(new Date().toISOString(), -21)) return { fecha: f, texto: x.compromiso, manual: false };
  }
  return null;
}
export const cotizacionAbierta = (c) => { const q = c.uq; if (!q || q.convertida || dias(q.fecha) > 30) return null; const imp = ultimaImp(c); return !imp || new Date(q.fecha) > new Date(imp) ? q : null; };
const faltaTxt = (c) => { const f = Array.isArray(c.extra?.falta) ? c.extra.falta.filter(Boolean) : []; return f.length ? `Le falta: ${f.slice(0, 3).join(" · ")}` : ""; };
// Lo que dice el análisis, solo si ya leyó lo último del chat.
const alDia = (c) => !!c.analizado_at && (!c.last_msg_at || new Date(c.analizado_at) >= new Date(c.last_msg_at));
// Un análisis de días atrás que dice "hoy" o "ayer" confunde: ese texto queda solo en el detalle.
const VIEJO = /\b(hoy|ayer|anoche|reci[eé]n|esta (mañana|tarde|semana))\b/i;
const vigente = (c, t) => alDia(c) && !!t && !(dias(c.analizado_at) >= 1 && VIEJO.test(t));
const accion = (c, porDefecto) => (vigente(c, c.siguiente) && !/^esperar/i.test(c.siguiente) ? c.siguiente : porDefecto);
const lecturaFila = (c, k = 130) => (vigente(c, c.lectura) ? corto(c.lectura, k) : "");

export function motivo(c, hoy) {
  const fuera = (porque) => ({ tab: null, toca: false, porque, prio: -1 });
  if (c.es_mybox) return fuera("mybox");
  if (esLead(c) && c.temperatura === "no_cliente") return fuera("no_cliente");
  const toque = ultimoToque(c); const dT = dias(toque);
  const intReg = n(c.intentos_sin_respuesta);
  // Seguimientos sin respuesta: los registrados en el panel o, si escribió desde el celular, los días
  // en que se le escribió después de su último mensaje (el primero es la respuesta, no un seguimiento).
  const int = Math.max(intReg, Math.max(0, n(c.salidas_sin_resp) - (c.last_in_at ? 1 : 0)));
  const imps = importaciones(c); const prod = c.extra?.producto || "";
  const calor = c.temperatura === "caliente" ? 12 : c.temperatura === "tibio" ? 5 : 0;

  // 1 · Escribió y espera algo: va primero aunque tenga una operación en curso o esté marcado.
  if (esperaRespuesta(c)) {
    const d = (Date.now() - new Date(c.last_in_at).getTime()) / DIA_MS; // con decimales: lo más reciente, arriba
    return { tab: "sin_contestar", toca: true, etiqueta: `Sin contestar · ${haceTxt(c.last_in_at)}`, detalle: (alDia(c) && c.extra?.pendiente) || (c.last_preview ? `“${corto(c.last_preview, 120)}”` : "Escribió y no se le contestó"), hacer: accion(c, "Contestarle"), sub: faltaTxt(c), prio: 400 - Math.min(30, d) + calor, contestar: true };
  }
  // 2 · Perdidos.
  const nc = c.followup_status === "no_contactar" || c.marketing_opt_out;
  if (nc || c.stage === "perdido" || (c.followup_status === "no_interesado" && dT != null && dT < 120)) {
    return { tab: "perdidos", toca: false, nc, etiqueta: c.marketing_opt_out ? "Se dio de baja" : nc ? `No contactar${c.no_contactar_at ? ` · desde el ${fechaDM(c.no_contactar_at)}` : ""}` : c.followup_status === "no_interesado" ? `No le interesa · ${diasTxt(dT)}` : "Perdido", detalle: corto(c.no_contactar_nota || c.ultimo_note || lecturaFila(c) || ""), hacer: nc ? "" : `Vuelve solo a dormidos ${dT != null && dT < 120 ? `en ${120 - dT} días` : "más adelante"}`, sub: "", prio: -(dT || 0) };
  }
  // 3 · Quedamos en algo.
  const comp = compromisoDe(c, hoy);
  if (comp) {
    const toca = comp.fecha <= hoy;
    return { tab: "quedamos", toca, vuelve: comp.fecha, etiqueta: toca ? (comp.fecha === hoy ? "Quedamos en algo · es hoy" : `Quedamos en algo · era el ${fechaDM(comp.fecha)}`) : `Quedamos en algo · para el ${fechaDM(comp.fecha)}`, detalle: corto(comp.texto) || (comp.manual ? "Agendaste volver a escribirle" : ""), hacer: accion(c, prod ? `Retomar lo de ${prod}` : "Retomar lo que quedó pendiente"), sub: cotizacionAbierta(c) ? `Tiene cotización de USD ${fmtUsd(c.uq.total)}` : faltaTxt(c), prio: 300 + calor + (toca ? Math.min(20, dias(`${comp.fecha}T12:00:00-03:00`) || 0) : 0) };
  }
  // Con algo en curso no hay nada que venderle hoy.
  if (enCurso(c).length) return fuera("en_curso");
  const sinWa = !waNum(c);

  // 4 · Cotización abierta.
  const q = cotizacionAbierta(c);
  if (q && int < 3 && !sinWa) {
    const dQ = dias(q.fecha) || 0;
    const tocadoDespues = !!toque && new Date(toque) > new Date(q.fecha);
    const respondio = !!c.last_in_at && new Date(c.last_in_at) > new Date(q.fecha);
    const que = [q.prod ? corto(q.prod, 40) : "", `USD ${fmtUsd(q.total)}`, canalTxt(q.canal)].filter(Boolean).join(" · ");
    const dV = q.vence ? -dias(q.vence) : null;
    const vence = dV == null ? "" : dV > 0 ? `vence en ${dV} día${dV === 1 ? "" : "s"}` : dV === 0 ? "vence hoy" : "ya venció";
    let toca, etiqueta, hacer, vuelve = null;
    if (!q.enviada && !tocadoDespues) { toca = true; etiqueta = `Cotizó en el portal · ${diasTxt(dQ)}`; hacer = "Escribirle hoy: está mirando precios ahora"; }
    else if (q.enviada && !respondio) { toca = dT == null || dT >= 2; etiqueta = `Cotización enviada · sin respuesta ${diasTxt(dT ?? dQ)}`; hacer = "Preguntarle si la pudo ver y qué le falta para avanzar"; if (!toca) vuelve = sumarDias(toque, 2); }
    else { toca = dT == null || dT >= 3; etiqueta = `Cotización abierta · ${q.enviada ? "se la mandaste" : "la armó"} ${diasTxt(dQ)}`; hacer = accion(c, "Preguntarle qué le falta para avanzar"); if (!toca) vuelve = sumarDias(toque, 3); }
    return { tab: "cotizaciones", toca, vuelve, etiqueta, detalle: que, hacer, sub: [int > 0 && tocadoDespues ? veces(int + 1) : "", vence, imps === 0 ? "Nunca importó con nosotros" : `${imps} importaci${imps === 1 ? "ón" : "ones"}`].filter(Boolean).join(" · "), monto: n(q.total), montoTxt: "cotización", intento: int + 1, prio: 200 + (dQ <= 2 ? 30 : dQ <= 7 ? 20 : dQ <= 14 ? 10 : 0) + Math.min(12, Math.log10(1 + n(q.total)) * 3) + calor - int * 8 };
  }

  // 5 · Nuevos: escribió o se registró en el último mes y todavía no cotizó ni importó.
  const lead = esLead(c);
  const dAlta = dias(c.created_at) ?? 999; const dMsg = dias(c.last_msg_at);
  const nuevo = imps === 0 && (lead ? Math.min(dAlta, dMsg ?? 999) <= 30 : n(c.quotes_total) === 0 && dAlta <= 30);
  if (nuevo && int < 3 && !sinWa) {
    const espera = [2, 4, 7][Math.min(int, 2)];
    const toca = dT == null || dT >= espera;
    const origen = c.source === "ad" ? `Llegó por un anuncio${c.campaign_name ? ` · ${corto(c.campaign_name, 40)}` : ""}` : "";
    return { tab: "nuevos", toca, vuelve: toca ? null : sumarDias(toque, espera), etiqueta: lead ? `Nuevo · escribió ${diasTxt(dAlta)}` : `Nuevo · se registró ${diasTxt(dAlta)}`, detalle: lecturaFila(c) || origen || (lead ? "Escribió por WhatsApp y no se registró" : "Se registró y todavía no cotizó"), hacer: accion(c, prod ? `Retomar lo de ${prod}` : "Preguntarle qué quiere traer y si es su primera vez"), sub: [int > 0 ? veces(int + 1) : "", faltaTxt(c)].filter(Boolean).join(" · "), intento: int + 1, prio: 150 + (dAlta <= 3 ? 25 : dAlta <= 10 ? 15 : 5) + calor - int * 8 };
  }

  // 6 · Recompra: ya importó y la última entrega fue en los últimos seis meses.
  const imp = ultimaImp(c); const dImp = dias(imp);
  if (imps > 0 && dImp != null && dImp <= 180 && !sinWa) {
    const cad = n(c.cadencia_dias);
    const porImpo = n(c.facturado_usd) > 0 && n(c.ops_cerradas) > 0 ? n(c.facturado_usd) / n(c.ops_cerradas) : 0;
    const base = { tab: "recompra", monto: porImpo, montoTxt: "por importación", sub: `${imps} importaci${imps === 1 ? "ón" : "ones"}${n(c.facturado_usd) > 0 ? ` · USD ${fmtUsd(c.facturado_usd)} en total` : ""}` };
    const nuestro = nuestroToque(c);
    const tocadoPost = !!nuestro && new Date(nuestro) > new Date(imp);
    if (dImp < 3) return { ...base, toca: false, vuelve: sumarDias(imp, 3), etiqueta: `Recompra · le entregamos ${diasTxt(dImp)}`, detalle: c.ultima_op_code ? `${c.ultima_op_code}${prod ? ` · ${prod}` : ""}` : "", hacer: "En unos días, preguntarle cómo llegó todo", prio: 60 };
    if (dImp <= 21 && !tocadoPost) return { ...base, toca: true, posEntrega: true, etiqueta: `Recompra · le entregamos ${diasTxt(dImp)}`, detalle: c.ultima_op_code ? `${c.ultima_op_code}${prod ? ` · ${prod}` : ""}` : "", hacer: "Preguntarle cómo llegó todo y pedirle la reseña", prio: 140 + Math.min(10, Math.log10(1 + n(c.facturado_usd)) * 2.5) };
    const descanso = intReg >= 2 ? 90 : 21;
    const descansa = dT != null && dT < descanso;
    const pasado = imps >= 2 && cad >= 7 && dImp > cad * 1.2;
    if (!pasado && dImp < 45) return { ...base, toca: false, vuelve: sumarDias(imp, 45), etiqueta: `Recompra · importó ${diasTxt(dImp)}`, detalle: "Todavía es pronto para volver a ofrecerle", hacer: "", prio: 40 };
    const valor = Math.min(20, Math.log10(1 + n(c.facturado_usd)) * 4); const rep = imps >= 3 ? 10 : imps === 2 ? 6 : 0;
    return { ...base, toca: !descansa, vuelve: descansa ? sumarDias(toque, descanso) : null, etiqueta: pasado ? "Recompra · se está enfriando" : `Recompra · importó ${diasTxt(dImp)}`, detalle: pasado ? `Importaba cada ${Math.round(cad)} días, lleva ${dImp}` : lecturaFila(c) || `La última fue ${c.ultima_op_code || ""} ${diasTxt(dImp)}`.replace(/\s+/g, " "), hacer: accion(c, prod ? `Preguntarle por la próxima compra de ${prod}` : "Preguntarle si está por traer algo"), sub: [intReg > 0 ? veces(intReg + 1) : "", base.sub].filter(Boolean).join(" · "), intento: intReg + 1, prio: 70 + valor + rep + (pasado ? 12 : 0) + calor - Math.min(20, intReg * 10) };
  }

  // 7 · Dormidos: todo lo demás.
  const descanso = intReg >= 2 ? 90 : 45;
  const descansa = dT != null && dT < descanso;
  const dq2 = dias(c.ultima_quote_fecha);
  let etiqueta, detalle, base = 10, monto = 0, montoTxt = "";
  if (imps > 0) { etiqueta = `Dormido · importó ${diasTxt(dImp)}`; detalle = `${imps} importaci${imps === 1 ? "ón" : "ones"}${n(c.facturado_usd) > 0 ? ` · USD ${fmtUsd(c.facturado_usd)} en total` : ""}`; base = 30 + Math.min(15, Math.log10(1 + n(c.facturado_usd)) * 3); monto = n(c.facturado_usd) > 0 && n(c.ops_cerradas) > 0 ? n(c.facturado_usd) / n(c.ops_cerradas) : 0; montoTxt = "por importación"; }
  else if (n(c.quotes_total) > 0 || c.uq) { const f = c.ultima_quote_fecha || c.uq?.fecha; const d = dias(f); etiqueta = `Dormido · cotizó ${d != null && d > 45 ? `en ${MESES[new Date(f).getMonth()]}` : diasTxt(d)}`; detalle = [canalTxt(c.ultima_quote_canal || c.uq?.canal), `USD ${fmtUsd(c.ultima_quote_total || c.uq?.total)}`, n(c.quotes_total) > 1 ? `${c.quotes_total} cotizaciones` : "", "nunca importó"].filter(Boolean).join(" · "); base = 20 + (d <= 60 ? 12 : d <= 120 ? 6 : 0); monto = n(c.ultima_quote_total || c.uq?.total); montoTxt = "cotización"; }
  else if (lead) { etiqueta = `Dormido · escribió ${diasTxt(dMsg ?? dAlta)}`; detalle = lecturaFila(c) || "Escribió por WhatsApp y no avanzó"; base = 15; }
  else { etiqueta = `Dormido · se registró ${diasTxt(dAlta)}`; detalle = "Nunca cotizó"; base = 5 + (dAlta <= 90 ? 6 : 0); }
  if (lecturaFila(c) && imps === 0 && !lead) detalle = `${detalle} · ${lecturaFila(c, 100)}`;
  const tocaD = !descansa && !sinWa && !(dq2 != null && dq2 > 365 && imps === 0);
  return { tab: "dormidos", toca: tocaD, vuelve: descansa ? sumarDias(toque, descanso) : null, etiqueta, detalle: sinWa ? `${detalle} · sin WhatsApp cargado` : detalle, hacer: accion(c, prod ? `Retomar lo de ${prod}` : imps > 0 ? "Preguntarle si está importando algo" : "Preguntarle si sigue con la idea de importar"), sub: [intReg > 0 ? veces(intReg + 1) : "", c.extra?.objecion && c.extra.objecion !== "ninguna" ? `Lo frenó: ${c.extra.objecion}` : ""].filter(Boolean).join(" · "), monto, montoTxt, intento: intReg + 1, prio: base + calor - Math.min(15, intReg * 8) };
}

// La cola entera: cada fila con su motivo (m) y las listas por solapa, ya ordenadas.
export function armarCola(rows, hoy) {
  const por = Object.fromEntries(SOLAPAS.map((s) => [s.k, []]));
  let hechos = 0;
  for (const c of rows) {
    const m = motivo(c, hoy);
    if (fechaAR(nuestroToque(c)) === hoy && !c.es_mybox && c.temperatura !== "no_cliente") hechos++;
    if (m.tab) por[m.tab].push({ ...c, m });
  }
  const orden = (a, b) => Number(b.m.toca) - Number(a.m.toca) || b.m.prio - a.m.prio || String(a.m.vuelve || "").localeCompare(String(b.m.vuelve || ""));
  for (const k of Object.keys(por)) por[k].sort(orden);
  const tocan = (k) => por[k].filter((c) => c.m.toca);
  const recompra = tocan("recompra"); const pos = recompra.filter((c) => c.m.posEntrega); const resto = recompra.filter((c) => !c.m.posEntrega);
  por.hoy = [...tocan("sin_contestar"), ...tocan("quedamos"), ...tocan("cotizaciones").slice(0, RACION.cotizaciones), ...tocan("nuevos").slice(0, RACION.nuevos), ...pos, ...resto.slice(0, RACION.recompra), ...tocan("dormidos").slice(0, RACION.dormidos)].sort((a, b) => b.m.prio - a.m.prio);
  const cuenta = Object.fromEntries(SOLAPAS.map((s) => [s.k, s.k === "perdidos" ? por.perdidos.length : s.k === "hoy" ? por.hoy.length : tocan(s.k).length]));
  return { por, cuenta, hechos };
}
