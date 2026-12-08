// lib/crm-analisis.js — el análisis comercial de una persona (23/11/2026). Junta todo lo que se sabe
// (qué importó, qué cotizó, qué se habló por WhatsApp, qué contactos de seguimiento hubo) y le pide a
// Claude una lectura: qué tan caliente está, en qué quedó, qué conviene hacer y qué mensaje mandarle.
// El resultado va a crm_analisis y lo muestran Contactos, Seguimiento y la ficha del chat.
// Solo servidor. Lo llaman /api/cron/crm-analisis (de a tandas) y el botón "Analizar de nuevo".
import { callClaudeText, esSinSaldo } from "./anthropic";
import { apodoDe } from "./apodos";
import { esLead, importaciones, n as num } from "./crm-seguimiento";
import { SALUDO_H, SALUDO_M, SALUDO_N, IDEAS, CIERRES, GRUPO, PRESENTACION, elegir } from "./crm-mensaje";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sbh = (extra = {}) => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...extra }; };
const sb = (p, o = {}) => fetch(`${SB_URL}/rest/v1${p}`, { ...o, headers: sbh(o.headers || {}), cache: "no-store" });
const leer = (p) => sb(p).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);

const VISTA = { image: "[foto]", video: "[video]", audio: "[audio]", document: "[documento]", sticker: "[sticker]", location: "[ubicación]", contacts: "[contacto]", media_placeholder: "[adjunto]" };
const CANAL = { aereo_blanco: "aéreo courier (formal)", aereo_negro: "aéreo courier", maritimo_blanco: "marítimo LCL/FCL", maritimo_negro: "marítimo" };
const FISCAL = { responsable_inscripto: "responsable inscripto", monotributista: "monotributista", monotributo: "monotributista", ninguna: "consumidor final", consumidor_final: "consumidor final" };
const OUTCOME = { enviado: "se le escribió", sin_respuesta: "no respondió", respondio: "respondió", va_a_importar: "dijo que va a importar", mas_adelante: "dijo que más adelante", no_interesado: "dijo que no le interesa", nota: "nota" };
// Fechas en hora de Argentina (el servidor corre en UTC). Una fecha sola ("2026-11-23") no se corre.
const dia = (iso) => { if (!iso) return ""; const sola = typeof iso === "string" && iso.length <= 10; const d = new Date(new Date(iso).getTime() - (sola ? 0 : 3 * 3600e3)); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`; };
const diaHora = (iso) => { const d = new Date(new Date(iso).getTime() - 3 * 3600e3); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
const diaAr = (t) => Math.floor((t - 3 * 3600e3) / 864e5);
const hace = (iso) => { if (!iso) return ""; const d = diaAr(Date.now()) - diaAr(new Date(iso).getTime()); return d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`; };
const usd = (v) => `USD ${Math.round(Number(v || 0)).toLocaleString("es-AR")}`;

// Los campos desde "espera" (08/12/2026) alimentan la cola del vendedor (lib/crm-seguimiento.js →
// motivo): se guardan juntos en crm_analisis.extra. Sin null en los enum: "" o "ninguna" es "no hay".
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["temperatura", "lectura", "siguiente", "basico", "mensaje", "no_cliente", "espera", "pendiente", "compromiso", "compromiso_fecha", "producto", "sabe", "falta", "objecion"],
  properties: {
    temperatura: { type: "string", enum: ["caliente", "tibio", "frio"] },
    lectura: { type: "string" },
    siguiente: { type: "string" },
    basico: { type: "boolean" },
    mensaje: { type: "string" },
    no_cliente: { type: "boolean" },
    espera: { type: "boolean" },
    pendiente: { type: "string" },
    compromiso: { type: "string" },
    compromiso_fecha: { type: "string" },
    producto: { type: "string" },
    sabe: { type: "array", items: { type: "string" } },
    falta: { type: "array", items: { type: "string" } },
    objecion: { type: "string", enum: ["precio", "tiempos", "confianza", "otro", "ninguna"] },
  },
};

const SYSTEM = `Sos el analista comercial de Argencargo, una empresa argentina que trae mercadería de China para clientes de todo el país: courier aéreo (llega en 7 a 15 días) y marítimo (más barato, tarda unos dos meses). Los clientes son comerciantes y emprendedores que revenden lo que importan.

Te paso todo lo que el sistema sabe de UNA persona: sus datos, qué importó, qué cotizó, lo que se habló por WhatsApp y los contactos de seguimiento anteriores. Cruzá todo y decile al vendedor en qué está esa persona y qué conviene hacer.

Cosas que tenés que saber para leer bien los datos:
- Las cotizaciones las arma el cliente solo, en la calculadora del portal. Una cotización NO significa que habló con alguien: significa que estuvo mirando precios para ese producto. La excepción son las que dicen "ENVIADA POR ARGENCARGO": esas se las armó el vendedor y se las mandó por WhatsApp con un link; ahí sí hubo charla y lo que importa es si la vio y qué contestó.
- Una importación entregada hace menos de tres semanas: lo que corresponde es preguntarle cómo llegó todo y si quedó conforme, no venderle otra cosa.
- Importar = una operación entregada. Un cliente que ya importó varias veces vale mucho más que uno nuevo.
- En el chat, "Argencargo" es el vendedor (Bauti, el dueño, o Facu) y "Cliente" es la persona.
- Si la última palabra del chat fue del cliente y nadie le contestó, eso es lo primero que hay que resolver.
- Si no hay chat guardado no quiere decir que nunca hablaron: el WhatsApp se conectó al sistema hace poco.

Devolvé:
- temperatura:
  "caliente" = hay una señal concreta de compra: hizo una consulta puntual por chat hace pocos días, dijo que va a importar, está esperando algo de Argencargo, es un cliente que ya importó y volvió a cotizar hace pocos días, o cotizó varias veces el mismo producto en la última semana.
  "tibio" = hubo interés real pero sin señal de compra todavía, o se enfrió: cotizó una vez en las últimas semanas y nada más, importó hace unos meses y puede repetir, quedó en avisar.
  "frio" = sin señales: se registró y nada más, cotizó hace más de dos meses, curioseó una sola vez, no contesta.
  Una sola cotización, por reciente que sea, no alcanza para "caliente": mucha gente cotiza para mirar precios.
- lectura: 1 o 2 frases concretas con lo que importa: qué producto, qué monto, cuándo, en qué quedó. Sin relleno, sin repetir el nombre. Esto se lee días después: no escribas "hoy", "ayer" ni "hace 2 días"; poné la fecha ("el 28/11").
- siguiente: una sola frase con la acción concreta que conviene hacer (o "Esperar" y hasta cuándo, si no conviene escribirle). Sin "hoy" ni "ayer": también se lee días después.
- basico: true si no hay ningún tema puntual para retomar y alcanza con un saludo corto para reabrir la charla. false si hay algo concreto (una cotización reciente, un pedido o una duda sin contestar, un cliente que ya importó y vale la pena cuidar) que tiene que llevar una persona.
- mensaje: el WhatsApp que le mandaría Bauti, el dueño, tipeado por él desde el celular. Tiene que parecer escrito por él, no por un sistema. Leé abajo cómo escribe y copialo.

  CÓMO ESCRIBE BAUTI (sacado de sus chats reales):
  · Sin tildes: "como va", "como andas", "todo bien?", "seguis", "habias", "cotizacion", "tenes", "estas". Los nombres propios van como te los paso.
  · Sin signos de apertura (¿ ¡) y sin punto final. Casi sin comas. Mayúscula solo en la primera letra del mensaje y en los nombres (China, Argencargo).
  · Corto y seco: una o dos preguntas, como mucho 3 frases cortas y unos 170 caracteres. Sin emojis.
  · Palabras suyas: "querido" (solo a hombres), "como va", "todo bien?", "che", "que onda", "coti", "impo", "avisame", "lo vemos", "cualquier cosa", "dale".
  · Así suenan sus mensajes de verdad: "Querido como va" · "nico como va, todo bien?" · "venis importando actualmente?" · "venis importando con otra empresa?" · "que te falta para avanzar?" · "estas para avanzar con la importacion?" · "estuviste hablando ya con algun proveedor" · "bueno, si necesitas volver a importar avisame" · "lo que necesites avisame!" · "cuando tengas eso pasame y lo vemos".
  · Nunca: "te doy una mano", "cerrar los numeros", "lo vemos juntos", "cualquier duda te ayudo", "te escribo para", "queria saber", "espero que estes bien", "estimado", "capo", "crack", "genio", "quedo a disposicion", plural de empresa ("vimos", "queremos"), listas, precios, plazos, promesas.

  CÓMO SE ARMA: al final de los datos viene el bloque "MENSAJE PARA ESTA PERSONA" con el grupo, el saludo y una idea para la pregunta. Usá ese saludo tal cual (elegí el de hombre o el de mujer por el nombre; si el nombre no es de una persona o no queda claro, el neutro) y, si dice que hay que presentarse, sumá la presentación pegada al saludo. Después va la pregunta según el grupo:
  · Importó y no volvió: el mensaje es a la persona, no a la venta. La pregunta es siempre por él o por el negocio y por si está trayendo algo: "volviste a importar algo?", "estas importando algo actualmente?", "como viene el negocio?". No nombres cotizaciones viejas. Solo si volvió a cotizar en el último mes podés sumar, después de esa pregunta, una frase corta sobre eso ("vi que estuviste cotizando las botellas, las estas por traer?").
  · Cotizó y no importó: igual de humano, pero apuntando a lo que cotizó, nombrado en dos o tres palabras como lo diría alguien ("las macetas", "la maquina de helado"), sin cantidades, sin el canal y sin el monto: "vi que habias cotizado las macetas, seguis con la idea de traerlas?".
  · Se registró y nunca cotizó: bien suelto, sin nada puntual: "che que onda, estas con ganas de traer algo de China?", "venis importando o seria tu primera vez?".
  · Escribió por WhatsApp y no se registró: retomá lo que se habló en el chat, en una frase: "pudiste ver lo de las zapatillas?", "al final avanzaste con eso?". Si no hubo nada concreto, como el que nunca cotizó.
  La idea que te paso es una guía para que los mensajes no salgan todos iguales: adaptala a los datos de esta persona y no la copies si no encaja. Si en el chat quedó algo concreto pendiente (una pregunta sin contestar, algo que el cliente iba a mandar o confirmar), el mensaje retoma eso en vez de la idea, con el mismo tono. Aunque sea básico, el mensaje lleva la pregunta del grupo.
  Este mensaje no es una respuesta al chat: se manda días o semanas después, cuando la charla ya se enfrió, para retomar a la persona. No contestes lo último que se dijo ("dale", "ahi te paso", "quedo atento"): volvé sobre el tema como quien escribe de nuevo después de un tiempo ("pudiste ver lo del proveedor?", "al final te llego la muestra?"). La única excepción es que el último mensaje sea del cliente y haya quedado sin contestar: ahí el mensaje le contesta eso, sin afirmar que ya se hizo, se consultó o se revisó algo ("ya lo chequee", "ya consulte") y sin prometer avisos: si no sabés la respuesta, preguntá o pedí lo que falta.
  Formato: el saludo (y la presentación, si va, separada con una coma cuando el saludo no termina en signo de pregunta) en el primer renglón; la pregunta y el cierre en el segundo. Nada más.
  Lo de escribir sin tildes vale solo para "mensaje": "lectura" y "siguiente" van en castellano normal, con sus tildes.

- no_cliente: true SOLO si por el chat queda claro que esta persona no es un cliente ni un posible cliente de Argencargo: es un proveedor, un agente de carga o depósito en China, un despachante, un empleado o socio, un familiar o amigo, alguien que ofrece un servicio, o un número equivocado. Si está registrada como cliente, o ante la duda, false. Cuando sea true, decí en "lectura" quién es.

- espera: true si lo último del chat es del cliente y está esperando algo de Argencargo: hizo una pregunta, pidió un precio o una cotización, mandó los datos para que le coticen, avisó algo que hay que contestarle. false si su último mensaje cierra la charla ("gracias", "dale", "ok", "ahi veo", "despues te aviso", "ya le consulto", un emoji, un sticker), si lo último lo escribió Argencargo, o si no hay chat.
- pendiente: si espera es true, qué está esperando, en una frase corta que arranque con el verbo ("Preguntó si puede traer 200 mochilas", "Mandó la proforma para cotizar"). Si no, "".
- compromiso: si en el chat o en el seguimiento se quedó en algo para más adelante, contalo en una frase corta, citando lo que dijo si sirve ("Dijo: cobro el 10 y arranco", "Quedó en pasar el peso cuando el proveedor conteste", "Bauti quedó en mandarle la cotización"). Cuenta tanto lo que quedó en hacer el cliente como lo que quedó en hacer Argencargo. Tiene que haber una promesa concreta de alguno de los dos: haberle mandado una cotización, un audio o una explicación NO es un compromiso (eso se sigue por otro lado), y tampoco una frase de cortesía ("cualquier cosa te aviso", "lo tengo en cuenta"). Si no se quedó en nada, "".
- compromiso_fecha: el día (AAAA-MM-DD) en que hay que volver a escribirle por ese compromiso. Si se dijo un día, ese; "la semana que viene", el lunes siguiente; "a fin de mes" o "el mes que viene", ese momento; si no se dijo cuándo, cinco días después del último mensaje del chat. Si no hay compromiso, "".
- producto: lo que quiere traer, en dos a cuatro palabras y en minúscula ("luces LED", "repuestos de moto", "artículos de pilates"). Si no se sabe, "".
- sabe: lo que ya se sabe de esta persona para venderle, como etiquetas cortas (hasta 5, de dos a cuatro palabras): si ya importa o sería su primera vez, la condición fiscal, si ya tiene proveedor, el producto, cantidades o presupuesto, el canal que quiere. Solo lo que surge de los datos.
- falta: lo que todavía falta saber para poder cotizarle o cerrar, como etiquetas cortas (hasta 4), con estas palabras cuando aplique: "si ya importa", "qué mercadería", "condición fiscal", "proveedor", "peso y medidas", "valor de la mercadería", "cantidad". Quien ya importó con Argencargo no necesita las tres primeras. Si no falta nada, lista vacía.
- objecion: lo que lo frena, si lo dijo o se nota en el chat: "precio", "tiempos", "confianza" u "otro". Si no hay nada, "ninguna".

No inventes datos: usá solo lo que está abajo. No prometas precios, plazos ni descuentos.`;

// Lo nuevo del análisis, limpio para guardar en crm_analisis.extra.
const etiquetas = (v, max) => (Array.isArray(v) ? v.map((x) => String(x || "").trim().slice(0, 40)).filter(Boolean).slice(0, max) : []);
function extraDe(d, conChat) {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.compromiso_fecha || "").trim()) ? String(d.compromiso_fecha).trim() : "";
  const compromiso = fecha ? String(d.compromiso || "").trim().slice(0, 200) : "";
  return {
    espera: conChat && d.espera === true, pendiente: conChat && d.espera === true ? String(d.pendiente || "").trim().slice(0, 200) : "",
    compromiso, compromiso_fecha: compromiso ? fecha : "", producto: String(d.producto || "").trim().slice(0, 60),
    sabe: etiquetas(d.sabe, 5), falta: etiquetas(d.falta, 4), objecion: ["precio", "tiempos", "confianza", "otro"].includes(d.objecion) ? d.objecion : "ninguna",
  };
}


// ── El mensaje sugerido (26/11/2026): con la voz de Bauti y distinto según el grupo. El saludo y la
// idea de la pregunta se eligen acá, con la persona como semilla, para que no salgan todos iguales
// (analizando de a una persona, el modelo repetía siempre la misma fórmula).
export const grupoDe = (p) => (esLead(p) ? "lead" : importaciones(p) > 0 ? "importo" : num(p.quotes_total) > 0 ? "cotizo" : "nunca");
function guiaMensaje(p, pila, conChat) {
  const g = grupoDe(p);
  // La semilla cambia con cada contacto registrado: el segundo mensaje a la misma persona no repite el primero.
  const s = `${p.clave}:${num(p.contactos)}`;
  const con = (t) => t.replace("{n}", pila);
  const L = ["", "MENSAJE PARA ESTA PERSONA", `Grupo: ${GRUPO[g]}`];
  if (pila) { L.push(`Saludo si es hombre: "${con(elegir(SALUDO_H, s + "h"))}"`); L.push(`Saludo si es mujer: "${con(elegir(SALUDO_M, s + "m"))}"`); }
  L.push(`Saludo neutro: "${elegir(SALUDO_N, s + "n")}"`);
  // Sin chat guardado y sin haber importado nunca, puede no saber quién le escribe.
  L.push(!conChat && g !== "importo" ? `Presentarse: sí, pegado al saludo ("${PRESENTACION}")` : "Presentarse: no hace falta, ya lo conoce");
  L.push(`Idea para la pregunta: "${elegir(IDEAS[g], s + "i")}"`);
  const c = elegir(CIERRES, s + "c");
  L.push(c ? `Cierre: "${c}"` : "Cierre: ninguno");
  return L;
}

// Arma el texto que lee Claude. p = fila de crm_personas_v.
async function contexto(p) {
  const [ops, cots, fups, msgs] = await Promise.all([
    p.id ? leer(`/operations?client_id=eq.${p.id}&status=neq.cancelada&select=operation_code,description,channel,status,created_at,closed_at,delivery_completed_at,budget_total&order=created_at.desc&limit=6`) : [],
    p.id || p.contact_id ? leer(`/quotes?or=(${[p.id ? `client_id.eq.${p.id}` : null, p.contact_id ? `crm_contact_id.eq.${p.contact_id}` : null].filter(Boolean).join(",")})&select=quote_number,created_at,channel_name,client_selected_channel,total_cost,total_fob,total_weight,products,operation_id,public_token,expires_at&order=created_at.desc&limit=4`) : [],
    leer(`/client_followups?or=(${[p.id ? `client_id.eq.${p.id}` : null, p.contact_id ? `contact_id.eq.${p.contact_id}` : null].filter(Boolean).join(",")})&select=created_at,channel,outcome,note,next_at&order=created_at.desc&limit=6`),
    p.contact_id ? leer(`/crm_messages?contact_id=eq.${p.contact_id}&deleted=is.false&type=neq.reaction&select=direction,type,text,ts&order=ts.desc&limit=70`) : [],
  ]);
  const nombre = [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || p.company_name || p.wa_name || "sin nombre";
  const pila = apodoDe(p.first_name || p.wa_name || "") || String(p.first_name || p.wa_name || "").trim().split(/\s+/)[0] || "";
  const L = [];
  L.push(`Hoy es ${dia(new Date().toISOString())}.`);
  L.push("");
  L.push("PERSONA");
  L.push(`Nombre: ${nombre}${p.company_name && p.company_name !== nombre ? ` (${p.company_name})` : ""}`);
  L.push(`Nombre de pila para el saludo: ${pila || "(no hay: saludá sin nombre)"}`);
  L.push(p.id ? `Cliente registrado ${hace(p.created_at)} (${dia(p.created_at)})${p.tax_condition ? ` · ${FISCAL[p.tax_condition] || p.tax_condition}` : ""}` : `No está registrado en la plataforma. Escribió por WhatsApp por primera vez ${hace(p.created_at)}.`);
  if (p.source === "ad") L.push(`Llegó por un anuncio${p.campaign_name ? ` (${p.campaign_name})` : ""}.`);

  L.push("");
  L.push("IMPORTACIONES");
  if (!ops.length && !Number(p.mar_total)) L.push("Nunca importó.");
  for (const o of ops) {
    const entregada = o.status === "operacion_cerrada" || o.delivery_completed_at;
    L.push(`- ${o.operation_code} · ${CANAL[o.channel] || o.channel || ""} · ${o.description || "sin descripción"} · ${entregada ? `entregada ${hace(o.delivery_completed_at || o.closed_at || o.created_at)}` : `EN CURSO (${o.status})`}${Number(o.budget_total) > 0 ? ` · ${usd(o.budget_total)}` : ""}`);
  }
  if (Number(p.ops_total) > ops.length) L.push(`(${p.ops_total} operaciones en total, facturó ${usd(p.facturado_usd)}${Number(p.cadencia_dias) >= 7 ? `, suele volver cada ~${Math.round(p.cadencia_dias)} días` : ""})`);
  else if (Number(p.ops_cerradas) >= 2 && Number(p.cadencia_dias) >= 7) L.push(`(suele volver cada ~${Math.round(p.cadencia_dias)} días · facturó ${usd(p.facturado_usd)} en total)`);
  if (Number(p.mar_total) > 0) L.push(`Marítimo: ${p.mar_total} carga${Number(p.mar_total) === 1 ? "" : "s"}${Number(p.mar_activos) > 0 ? `, ${p.mar_activos} en curso` : ""}${p.mar_ultima_fecha ? `, la última llegó ${hace(p.mar_ultima_fecha)}` : ""}.`);
  if (Number(p.bultos_sin_op) > 0) L.push(`Tiene ${p.bultos_sin_op} bulto(s) en el depósito de China sin importación armada.`);

  L.push("");
  L.push("COTIZACIONES (las arma el cliente en la calculadora, salvo las que dicen ENVIADA POR ARGENCARGO)");
  if (!cots.length) L.push("Nunca cotizó.");
  for (const q of cots) {
    const prods = (Array.isArray(q.products) ? q.products : []).map((x) => `${String(x.description || "").trim()}${x.quantity ? ` x${x.quantity}` : ""}`).filter((x) => x && x !== "x").slice(0, 5).join("; ");
    L.push(`- ${q.quote_number || ""} · ${hace(q.created_at)} (${dia(q.created_at)}) · ${q.client_selected_channel || q.channel_name || ""} · total ${usd(q.total_cost)}${Number(q.total_fob) > 0 ? ` (mercadería ${usd(q.total_fob)})` : ""}${prods ? ` · ${prods}` : ""}${q.public_token ? ` · ENVIADA POR ARGENCARGO${q.expires_at ? ` (vence el ${dia(q.expires_at)})` : ""}` : ""}${q.operation_id ? " · SE CONVIRTIÓ EN IMPORTACIÓN" : ""}`);
  }
  if (Number(p.quotes_total) > cots.length) L.push(`(${p.quotes_total} cotizaciones en total)`);

  L.push("");
  L.push("SEGUIMIENTO ANTERIOR");
  if (!fups.length) L.push("Nunca se le hizo seguimiento.");
  for (const f of fups) L.push(`- ${dia(f.created_at)} · ${OUTCOME[f.outcome] || f.outcome || ""}${f.note ? ` · ${f.note}` : ""}${f.next_at ? ` · volver a escribir el ${dia(f.next_at)}` : ""}`);
  if (Number(p.intentos_sin_respuesta) > 0) L.push(`(${p.intentos_sin_respuesta} intento(s) seguidos sin respuesta)`);
  if (p.followup_next_at) L.push(`Hay una fecha agendada para volver a escribirle: ${dia(p.followup_next_at)}.`);
  if (p.notes) L.push(`Notas del vendedor: ${String(p.notes).slice(0, 400)}`);

  L.push("");
  L.push("WHATSAPP");
  if (!msgs.length) L.push("No hay chat guardado.");
  else {
    if (p.summary) L.push(`Resumen anterior: ${p.summary}${p.pending ? ` · Pendiente: ${p.pending}` : ""}`);
    L.push(`Último mensaje ${hace(p.last_msg_at)}; lo mandó ${p.last_direction === "in" ? "el cliente" : "Argencargo"}.`);
    for (const m of [...msgs].reverse()) L.push(`[${diaHora(m.ts)}] ${m.direction === "out" ? "Argencargo" : "Cliente"}: ${String(m.text || VISTA[m.type] || `[${m.type}]`).slice(0, 500)}`);
  }
  L.push(...guiaMensaje(p, pila, msgs.length > 0));
  return { texto: L.join("\n"), conChat: msgs.length > 0, pila };
}

// Analiza una persona y guarda el resultado. Devuelve la fila guardada o { error }.
export async function analizarPersona(p) {
  const base = { clave: p.clave, client_id: p.id || null, contact_id: p.contact_id || null, firma: p.firma, updated_at: new Date().toISOString() };
  const guardar = (fila) => sb(`/crm_analisis?on_conflict=clave`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) });
  try {
    const { texto, conChat } = await contexto(p);
    // Siempre el modelo principal (23/11/2026): el económico escribía mensajes con modismos que no son
    // de acá ("te late") y veía caliente a cualquiera que cotizaba. Se analiza solo cuando algo cambia.
    const out = await callClaudeText({ system: SYSTEM, user: texto, max_tokens: 1200, json_schema: SCHEMA, feature: "crm-analisis", sin_respaldo: true });
    let d; try { d = JSON.parse(String(out).replace(/```json\s*|\s*```/g, "").trim()); } catch { d = null; }
    if (!d || !["caliente", "tibio", "frio"].includes(d.temperatura) || !String(d.lectura || "").trim()) throw new Error("Claude no devolvió un análisis válido");
    // Solo un lead puede no ser cliente (proveedores y agentes escriben al mismo número): sale del seguimiento.
    const noCliente = d.no_cliente === true && !p.id;
    const fila = {
      ...base, temperatura: noCliente ? "no_cliente" : d.temperatura, lectura: String(d.lectura).trim().slice(0, 500), siguiente: String(d.siguiente || "").trim().slice(0, 300) || null,
      // A un cliente de MyBox no se le prepara mensaje: no entra en el seguimiento (27/11/2026).
      mensaje: noCliente || p.es_mybox ? null : String(d.mensaje || "").trim().slice(0, 700) || null,
      // La IA se queda solo con los fríos que no tienen nada puntual para retomar.
      quien: !noCliente && !p.es_mybox && d.basico === true && d.temperatura === "frio" ? "ia" : "humano",
      modelo: conChat ? "principal · con chat" : "principal", error: null, analizado_at: base.updated_at,
      extra: extraDe(d, conChat),
    };
    const r = await guardar(fila);
    if (!r.ok) throw new Error(`No se pudo guardar el análisis (${r.status})`);
    return fila;
  } catch (e) {
    // Claude sin saldo: no es un problema de esta persona. No se la marca; la tanda se corta y se retoma sola.
    if (esSinSaldo(e)) return { error: "Claude sin saldo", sinSaldo: true };
    // Sin la huella: se reintenta, pero recién a las 6 h (crm_analisis_pendientes), para no trabar la fila.
    await guardar({ clave: base.clave, client_id: base.client_id, contact_id: base.contact_id, updated_at: base.updated_at, error: String(e.message || e).slice(0, 300), analizado_at: base.updated_at }).catch(() => {});
    return { error: String(e.message || e) };
  }
}

export const personaPorClave = (clave) => leer(`/crm_personas_v?clave=eq.${encodeURIComponent(clave)}&select=*`).then((r) => r[0] || null);
export const personasPendientes = (limite) => sb(`/rpc/crm_analisis_pendientes`, { method: "POST", body: JSON.stringify({ p_limit: limite }) }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);
