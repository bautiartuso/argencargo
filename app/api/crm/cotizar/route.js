// POST /api/crm/cotizar {contact_id} — arma los datos de una cotización leyendo el chat (27/11/2026).
// Lo usa el botón "Generar cotización" de la extensión de WhatsApp Web: abre la calculadora del admin,
// que llama acá. Se leen los últimos mensajes guardados de ese contacto y Claude saca productos, precio,
// cantidad y bultos. Desde el 30/11/2026 también lee los adjuntos: las fotos, los PDF y las planillas
// del chat se le pasan al modelo en su lugar dentro de la conversación (una lista de precios mandada
// como foto vale igual que escrita). Lo que no se pudo abrir se avisa aparte para que no parezca
// completo algo que no lo está. No guarda nada: devuelve los datos y la calculadora los muestra para
// revisar; la cotización recién existe cuando Bautista la genera.
// Desde el 17/12/2026 lee con más contexto que el chat: la cuenta del cliente y sus últimas
// importaciones (productos y bultos reales). Si el chat no está vinculado, busca las cuentas que
// pueden ser de esa persona (mismo apellido o empresa, o una operación nombrada en el chat) y las
// propone. Y si el pedido es "lo mismo que la otra vez" o "el triple", la cotización sale de esa
// importación multiplicada: los números los arma el sistema, no el modelo.
import * as XLSX from "xlsx";
import { usuarioConRol } from "../../../../lib/auth-server";
import { callClaudeText } from "../../../../lib/anthropic";
import { GRAPH_CRM, tokenVigente, lineaCrm, lineasDe } from "../../../../lib/crm-wa";
import { candidatosCliente, cuentasPorOperacion, importacionesDe, textoImportaciones, escalarImportacion, viaDe } from "../../../../lib/crm-candidatos";

export const maxDuration = 120;
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sbh = () => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}` }; };
const leer = (p) => fetch(`${SB_URL}/rest/v1${p}`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);

// Adjuntos: se leen los más nuevos, con tope de cantidad y de peso (el pedido a Claude tiene límite).
// Los PDF de proveedor con fotos pesan más que una foto suelta (21/12/2026): tienen su propio tope.
const MAX_FOTOS = 8, MAX_DOCS = 3, MAX_BYTES = 4.5e6, MAX_BYTES_DOC = 10e6, MAX_TOTAL = 20e6;
const mimeDe = (v) => String(v || "").split(";")[0].trim().toLowerCase();
const ES_FOTO = /^image\/(jpeg|png|webp|gif)$/;
// "foto" | "pdf" | "planilla" | "otro" (un archivo que no se sabe leer) | null (no es foto ni documento)
const claseDe = (m) => {
  if (m.type === "image") return "foto";
  if (m.type !== "document") return null;
  const mime = mimeDe(m.media_mime), nombre = String(m.media_filename || "");
  if (ES_FOTO.test(mime)) return "foto";
  if (mime === "application/pdf" || /\.pdf$/i.test(nombre)) return "pdf";
  if (/spreadsheetml|ms-excel|text\/csv/.test(mime) || /\.(xlsx?|csv)$/i.test(nombre)) return "planilla";
  return "otro";
};
// Meta guarda el archivo; se pide en el momento (la URL vence a los 5 minutos).
async function bajar(mediaId, token, tope = MAX_BYTES) {
  try {
    const meta = await fetch(`${GRAPH_CRM}/${mediaId}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).then((r) => r.json());
    if (!meta?.url || Number(meta.file_size) > tope) return null;
    const f = await fetch(meta.url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!f.ok) return null;
    const buf = Buffer.from(await f.arrayBuffer());
    if (!buf.length || buf.length > tope) return null;
    return { buf, mime: mimeDe(meta.mime_type || f.headers.get("content-type")) };
  } catch { return null; }
}
// El bloque que entiende Claude para cada adjunto; null si no sirve.
function bloqueDe(clase, a) {
  try {
    if (clase === "foto") return ES_FOTO.test(a.mime) ? { type: "image", source: { type: "base64", media_type: a.mime, data: a.buf.toString("base64") } } : null;
    if (clase === "pdf") return a.buf.subarray(0, 5).toString("latin1") === "%PDF-" ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: a.buf.toString("base64") } } : null;
    if (clase === "planilla") {
      const wb = XLSX.read(a.buf, { type: "buffer" });
      const hojas = wb.SheetNames.slice(0, 4).map((n) => `Hoja "${n}":\n${XLSX.utils.sheet_to_csv(wb.Sheets[n], { blankrows: false }).slice(0, 8000)}`).filter((t) => t.length > 12);
      return hojas.length ? { type: "text", text: `Contenido de la planilla:\n${hojas.join("\n\n")}` } : null;
    }
  } catch {}
  return null;
}

const NUM = { type: ["number", "null"] };
const PRODUCTOS = { type: "array", items: { type: "object", additionalProperties: false, required: ["descripcion", "precio_usd", "cantidad"], properties: { descripcion: { type: "string" }, precio_usd: NUM, cantidad: NUM } } };
const BULTOS = { type: "array", items: { type: "object", additionalProperties: false, required: ["cantidad", "largo_cm", "ancho_cm", "alto_cm", "peso_kg", "peso_total_kg", "volumen_m3"], properties: { cantidad: NUM, largo_cm: NUM, ancho_cm: NUM, alto_cm: NUM, peso_kg: NUM, peso_total_kg: NUM, volumen_m3: NUM } } };
// Una opción por cada alternativa que el cliente pide cotizar (casi siempre una sola).
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["opciones", "origen", "bateria", "marca", "regimen", "via", "cuenta", "cuenta_segura", "falta"],
  properties: {
    opciones: { type: "array", items: { type: "object", additionalProperties: false, required: ["nombre", "total_usd", "base_operacion", "factor", "productos", "bultos"], properties: { nombre: { type: "string" }, total_usd: NUM, base_operacion: { type: "string" }, factor: NUM, productos: PRODUCTOS, bultos: BULTOS } } },
    origen: { type: "string", enum: ["China", "USA"] },
    bateria: { type: "boolean" },
    marca: { type: "boolean" },
    regimen: { type: "string", enum: ["responsable_inscripto", "monotributo", "no_dice"] },
    via: { type: "string", enum: ["aereo", "maritimo", "no_dice"] },
    cuenta: { type: "string" },
    cuenta_segura: { type: "boolean" },
    falta: { type: "array", items: { type: "string" } },
  },
};
const SYSTEM = `Sos el asistente de cotizaciones de Argencargo, una empresa argentina que importa mercadería de China y de Estados Unidos para sus clientes.
Te paso los últimos mensajes de un chat de WhatsApp entre el vendedor ("Argencargo") y una persona que quiere importar ("Cliente"). Sacá los datos para armar la cotización de lo que quiere traer AHORA (lo último que se está hablando).

Devolvé:
- opciones: normalmente UNA sola, con "nombre" vacío. Si el cliente pide cotizar varias alternativas del mismo pedido para comparar (por ejemplo "Opción 1 / Opción 2 / Opción 3" con distintas cantidades, o "cotizame 100 y 500 unidades"), devolvé una opción por cada alternativa, en el orden en que las pasó, con el "nombre" que les puso ("Opción 1", "500 unidades"). También van opciones separadas cuando el cliente pasa pedidos distintos, cada uno con su mercadería y sus cajas (por ejemplo una máquina por un lado y después una lista de accesorios, en mensajes o fotos distintos) y pide que le presupuesten "los dos", "ambos", "cada uno" o "por separado": una opción por pedido, con un nombre corto de la mercadería ("Camas de pilates", "Accesorios de gimnasio"). Un solo pedido con varios productos es una sola opción. Cada opción lleva sus propios productos y bultos, completos, y en "total_usd" el valor total de la mercadería de esa opción si el cliente lo dice ("Total: USD 7.325"); si no lo dice, null.
- productos (de cada opción): uno por cada producto distinto. Si un mismo producto viene en variantes con precio distinto (350 estampados a 3,50 y 250 lisos a 2,50), va una línea por variante.
  Variantes sin precio propio: si de un producto dan el total y la cantidad de cada variante pero no el precio de cada una ("1.500 u. – USD 4.700 (950 estampados + 550 lisos)"), usá los precios por variante que el cliente haya dado en otra parte del chat si con ellos la cuenta da ese total (950 × 3,50 + 550 × 2,50 = 4.700). Si no los dio o la cuenta no cierra, no separes: una sola línea con la cantidad total y precio_usd = total ÷ cantidad. Nunca dejes precio_usd en null cuando el chat da un total para esa línea. "descripcion": la mercadería y nada más, en castellano, corta y sin adjetivos ("Cortinas", "Auriculares inalámbricos", "Camperas y prendas de ropa"). No pongas "muestras de", "lote de", "pedido de" ni para qué es. "precio_usd": el precio por unidad en dólares que le pasó su proveedor. "cantidad": el total de unidades que quiere traer.
  Si dan el total de una línea y su cantidad pero no el precio por unidad ("1.500 u. – USD 4.700"): precio_usd = total ÷ cantidad, con hasta 4 decimales, y cantidad = esa cantidad.
  Si solo dan el valor total de la mercadería (valor FOB, valor comercial, "son USD 1.500 en total") sin cantidad: precio_usd = ese total y cantidad = 1. Eso alcanza para cotizar: no lo anotes en "falta".
- bultos (de cada opción): las cajas. "cantidad" de cajas iguales, medidas en centímetros y "peso_kg" bruto de UNA caja. Si dicen cuántas unidades entran por caja, calculá cuántas cajas hacen falta para la cantidad pedida (40 unidades a 20 por caja = 2 cajas). "peso_kg" es SIEMPRE el de una sola caja; si lo que dan es el peso de todas juntas, no lo pongas ahí: ponelo en "peso_total_kg" y dejá "peso_kg" en null (la división la hace el sistema). Si las medidas vienen en otra unidad, pasalas a centímetros. "volumen_m3" va en null cuando hay medidas.
  Si no dan las medidas de las cajas pero sí el volumen total de la carga (m³ o CBM): un solo bulto, medidas en null, volumen_m3 = ese volumen total. Si dicen cuántas cajas son, cantidad = esas cajas; si no, cantidad 1. El peso de toda la carga va en peso_total_kg (peso_kg en null). Usá los totales de la opción (no un bulto por producto). Eso alcanza para cotizar: no anotes medidas ni cantidad de cajas en "falta". Si solo dan el peso volumétrico (kg), volumen_m3 = peso volumétrico ÷ 200.
- origen: "USA" solo si queda claro que la mercadería sale de Estados Unidos; si no, "China".
- bateria: true si el producto lleva batería (litio, recargable, pilas incluidas); si no lleva o no se sabe, false.
- marca: true solo si se nombra una marca conocida o registrada (Apple, Nike, Samsung…) o dicen que lleva marca o logo; si es genérico, de fábrica, o no se dice nada, false.
- regimen: la condición fiscal si el cliente la dice en el chat: "responsable_inscripto" (responsable inscripto, RI, tiene empresa/SRL/SA, pide factura A) o "monotributo" (monotributista, consumidor final, particular). Si no lo dice, "no_dice".
- via: por dónde pide traerlo el cliente en este pedido: "maritimo" (por barco, marítimo, contenedor), "aereo" (por avión, aéreo, courier, urgente) o "no_dice".
- cuenta y cuenta_segura: ver "Cuenta del cliente e importaciones anteriores".
- falta: lista corta, en castellano, de lo que de verdad impide cotizar (por ejemplo "valor de la mercadería", "peso", "medidas o volumen"). Vacía si está todo.

Reglas:
- Lo último que se dijo corrige lo anterior ("40 unidades, perdón" reemplaza a "30 unidades").
- No inventes números: lo que no está en el chat va en null y se anota en "falta".
- Fotos y archivos: las fotos, los PDF y las planillas del chat van intercalados, justo después del mensaje que los trae. Leelos como parte de la conversación: una lista de precios, una proforma o una tabla de productos vale igual que si estuviera escrita. Una foto que solo muestra el producto sirve para saber qué es.
  En una tabla de proveedor va un producto por renglón. "cantidad" = el total de unidades del renglón (unidades por caja × cajas, si no lo da directo) y un bulto por renglón con sus cajas, sus medidas y el peso de UNA caja. Un renglón sin precio en número ("Combo", "a confirmar", vacío) va igual, con precio_usd null, y se anota en "falta" con el nombre del producto.
  Si una foto o un archivo trae datos que no se llegan a leer (borrosa, cortada, muy chica), no adivines: anotalo en "falta" ("no se lee bien la foto del 27/11").
- Los audios y los videos no los podés leer (aparecen como [audio], [video]), ni lo que figura como "no se pudo abrir". Si parece que un dato se pasó por ahí, anotalo en "falta".
- Si en el chat no se habla de ninguna mercadería para importar, devolvé opciones vacío y explicalo en "falta".

Cuenta del cliente e importaciones anteriores:
Antes del chat puede venir lo que el sistema sabe de esta persona: su cuenta y sus últimas importaciones con Argencargo (código de operación, vía, productos con cantidad y precio, y bultos reales). Eso es dato firme, vale igual que lo dicho en el chat.
- Si el chat no está vinculado a una cuenta, vienen las cuentas que PUEDEN ser de esta persona. Es común que quien escribe no sea el titular: un socio, un familiar o un empleado con el mismo apellido o de la misma empresa. En "cuenta" poné el código de cliente de la cuenta que corresponde a este chat, o "" si ninguna. "cuenta_segura" va en true solo si el chat lo confirma: habla de una importación que coincide con las de esa cuenta (la misma mercadería, las mismas cantidades, la operación nombrada) o nombra al titular. Compartir el apellido solo no alcanza: en ese caso poné el código pero con cuenta_segura false. Con el chat ya vinculado, "cuenta" va "" y cuenta_segura false.
- Pedido que repite una importación anterior: si el cliente pide lo mismo que ya trajo ("lo mismo que la otra vez", "igual que el pedido anterior", "otra tanda", "lo que trajimos") o un múltiplo ("el doble", "3 veces más", "esta vez 3.000" cuando había traído 1.000 de eso mismo), buscá esa importación en la lista (si no aclara cuál, la más nueva que tenga esa mercadería). En esa opción poné "base_operacion" = el código de la operación y "factor" = por cuánto se multiplica (1 si es igual; cantidad pedida ÷ cantidad que trajo si da una cantidad nueva: 3.000 ÷ 1.000 = 3), y dejá "productos" y "bultos" vacíos: el sistema los copia de la importación y los multiplica. No anotes en "falta" precio, cantidad, peso ni medidas: salen de la importación.
- Si pide lo de una importación anterior pero con cambios que no son multiplicar todo por lo mismo (otros productos, solo algunos, cantidades distintas en cada uno), no uses base_operacion: armá vos productos y bultos partiendo de los datos de esa importación (precio por unidad, unidades por caja, medidas y peso de cada caja) y ajustando las cajas a la cantidad nueva.
- Si no hay importaciones cargadas o el pedido no tiene que ver con ellas, "base_operacion" va "" y "factor" null, y todo sale del chat como siempre.
- La vía de la importación anterior no decide la de este pedido: "via" es lo que el cliente pide ahora.`;

const VISTA = { image: "[foto]", video: "[video]", audio: "[audio]", document: "[documento]", sticker: "[sticker]", location: "[ubicación]", contacts: "[contacto]", media_placeholder: "[adjunto]", revoke: "[mensaje eliminado]" };
const diaHora = (iso) => { const d = new Date(new Date(iso).getTime() - 3 * 3600e3); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
const num = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);

export async function POST(req) {
  const u = await usuarioConRol(req, ["admin", "empleado"]);
  if (!u) return Response.json({ error: "No autorizado" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(b.contact_id || ""))) return Response.json({ error: "Falta el contacto" }, { status: 400 });
  const con = (await leer(`/crm_contacts?id=eq.${b.contact_id}&select=id,client_id,name,wa_name,phone_number_id`))[0];
  if (!con) return Response.json({ error: "Contacto inexistente" }, { status: 404 });
  const mias = u.esVendedor ? await lineasDe(u.id) : null;
  const deLinea = mias ? `&phone_number_id=in.(${mias.join(",") || "0"})` : "";
  const desde = new Date(Date.now() - 30 * 864e5).toISOString();
  const [cl, msgs, numeros] = await Promise.all([
    con.client_id ? leer(`/clients?id=eq.${con.client_id}&select=id,client_code,first_name,last_name,tax_condition`) : [],
    leer(`/crm_messages?contact_id=eq.${con.id}&deleted=is.false&type=neq.reaction&ts=gte.${encodeURIComponent(desde)}&select=direction,type,text,media_id,media_mime,media_filename,ts&order=ts.desc&limit=90${deLinea}`),
    lineaCrm(con.phone_number_id).then((n) => (n ? [n] : [])),
  ]);
  const c = cl[0] || null;
  // Contexto de la cuenta: la vinculada o, si no hay, las que pueden ser de esta persona.
  const soloVendedor = u.esVendedor ? u.id : null;
  let cands = [];
  if (!c) {
    const [porOp, porNombre] = await Promise.all([
      cuentasPorOperacion(msgs.map((m) => m.text || "").join(" "), { soloVendedor }),
      candidatosCliente({ nombres: [con.name, con.wa_name], soloVendedor, max: 4 }),
    ]);
    cands = [...porOp, ...porNombre.filter((x) => !porOp.some((y) => y.id === x.id))].slice(0, 4);
  }
  const imps = msgs.length ? await importacionesDe(c ? [c.id] : cands.map((x) => x.id), c ? 5 : 3) : [];
  const codigoDe = (id) => (c && c.id === id ? c.client_code : cands.find((x) => x.id === id)?.code) || "";
  const nombreChat = String(con.name || con.wa_name || "").slice(0, 80);
  const contexto = c
    ? (imps.length ? `Cuenta vinculada a este chat: ${c.client_code || ""} · ${[c.first_name, c.last_name].filter(Boolean).join(" ")}\nSus últimas importaciones:\n${textoImportaciones(imps)}\n\n` : "")
    : (cands.length ? `Este chat NO está vinculado a ninguna cuenta. Nombre del chat: "${nombreChat}".\nCuentas que pueden ser de esta persona:\n${cands.map((x) => `- ${x.code} · ${x.nombre}${x.company_name && x.company_name !== x.nombre ? ` (${x.company_name})` : ""} · ${x.motivo} · ${x.importaciones} ${x.importaciones === 1 ? "importación" : "importaciones"}`).join("\n")}\n${imps.length ? `Importaciones de esas cuentas:\n${textoImportaciones(imps, (o) => ` (cuenta ${codigoDe(o.client_id)})`)}\n` : ""}\n` : "");
  const cliente = c ? { id: c.id, code: c.client_code || "", nombre: [c.first_name, c.last_name].filter(Boolean).join(" ").trim(), regimen: c.tax_condition === "responsable_inscripto" ? "responsable_inscripto" : "monotributo" } : { id: null, code: "", nombre: con.name || con.wa_name || "", regimen: null };
  // Quien todavía no es cliente no tiene condición fiscal cargada: vale la que dijo en el chat.
  if (!msgs.length) return Response.json({ ok: true, cliente, origen: "China", bateria: null, marca: null, productos: [], bultos: [], opciones: [], candidatos: cands.map((x) => ({ id: x.id, code: x.code, nombre: x.nombre, regimen: x.regimen, motivo: x.motivo, importaciones: x.importaciones })), via: null, ncm: {}, falta: ["No hay mensajes guardados de este chat"], mensajes: 0, adjuntos: null });

  // Adjuntos a leer: los más nuevos primero, hasta el tope. El resto queda como "no se pudo abrir".
  const token = numeros[0] ? await tokenVigente(numeros[0]).catch(() => null) : null;
  let nf = 0, nd = 0;
  const elegidos = msgs.filter((m) => { const k = claseDe(m); if (!k || k === "otro" || !/^\d+$/.test(String(m.media_id || ""))) return false; return k === "foto" ? nf++ < MAX_FOTOS : nd++ < MAX_DOCS; });
  const bajados = token ? await Promise.all(elegidos.map((m) => bajar(m.media_id, token, claseDe(m) === "foto" ? MAX_BYTES : MAX_BYTES_DOC))) : [];
  const bloques = new Map(); let peso = 0;
  elegidos.forEach((m, i) => { const a = bajados[i]; if (!a || peso + a.buf.length > MAX_TOTAL) return; const bl = bloqueDe(claseDe(m), a); if (bl) { bloques.set(m, bl); peso += a.buf.length; } });

  const quien = (m) => `[${diaHora(m.ts)}] ${m.direction === "out" ? "Argencargo" : "Cliente"}: `;
  const NOMBRE = { foto: "foto", pdf: "PDF", planilla: "planilla", otro: "archivo" };
  // con = con los adjuntos intercalados; sin = el mismo chat, solo texto (por si el pedido con adjuntos falla).
  const armar = (con) => {
    const partes = []; let txt = `${contexto}Chat:`;
    for (const m of [...msgs].reverse()) {
      const k = claseDe(m), bl = con ? bloques.get(m) : null, pie = String(m.text || "").slice(0, 5000);
      if (!k) { txt += `\n${quien(m)}${pie || VISTA[m.type] || `[${m.type}]`}`; continue; }
      const nombre = `${NOMBRE[k]}${m.media_filename ? ` "${String(m.media_filename).slice(0, 80)}"` : ""}`;
      if (!bl) { txt += `\n${quien(m)}[${nombre} que no se pudo abrir]${pie ? ` ${pie}` : ""}`; continue; }
      txt += `\n${quien(m)}[${nombre}, va a continuación]${pie ? ` ${pie}` : ""}`;
      partes.push({ type: "text", text: txt }, bl); txt = "";
    }
    if (txt) partes.push({ type: "text", text: txt });
    return con ? partes : partes.map((p) => p.text).join("");
  };
  const pedir = (user) => callClaudeText({ system: SYSTEM, user, max_tokens: 4000, json_schema: SCHEMA, feature: "crm-cotizar", sin_respaldo: Array.isArray(user) });
  let d, conAdjuntos = bloques.size > 0;
  try {
    let out;
    if (conAdjuntos) { try { out = await pedir(armar(true)); } catch (e) { console.error("[crm-cotizar] con adjuntos", e?.message || e); conAdjuntos = false; } }
    if (!conAdjuntos) out = await pedir(armar(false));
    d = JSON.parse(String(out).replace(/```json\s*|\s*```/g, "").trim());
  } catch (e) { console.error("[crm-cotizar]", e?.message || e); return Response.json({ error: "No se pudo leer el chat" }, { status: 502 }); }
  // Qué adjuntos entraron y cuáles no, para que la calculadora lo diga claro.
  const adjuntos = { fotos: 0, documentos: 0, fotos_sin_leer: 0, documentos_sin_leer: 0 };
  for (const m of msgs) { const k = claseDe(m); if (!k) continue; const ok = conAdjuntos && bloques.has(m); adjuntos[`${k === "foto" ? "fotos" : "documentos"}${ok ? "" : "_sin_leer"}`]++; }
  const prodDe = (l) => (Array.isArray(l) ? l : []).map((p) => ({ descripcion: String(p.descripcion || "").trim().slice(0, 120), precio_usd: num(p.precio_usd), cantidad: num(p.cantidad) })).filter((p) => p.descripcion).slice(0, 30);
  const bultoDe = (l) => (Array.isArray(l) ? l : []).map((k) => ({ cantidad: Math.max(1, Math.round(num(k.cantidad) || 1)), largo_cm: num(k.largo_cm), ancho_cm: num(k.ancho_cm), alto_cm: num(k.alto_cm), peso_kg: num(k.peso_kg) || (num(k.peso_total_kg) ? Math.round((num(k.peso_total_kg) / Math.max(1, Math.round(num(k.cantidad) || 1))) * 100) / 100 : null), volumen_m3: num(k.largo_cm) && num(k.ancho_cm) && num(k.alto_cm) ? null : num(k.volumen_m3) })).filter((k) => k.largo_cm || k.peso_kg || k.volumen_m3).slice(0, 30);
  // Red de seguridad: si una línea quedó sin precio y se conoce el total de la opción, lo que falta
  // del total se reparte parejo entre las unidades sin precio. El valor de la mercadería queda bien,
  // que es lo que mueve la cotización; el aviso va en "falta" para que se sepa que es un promedio.
  const promediados = [];
  const completar = (nombre, productos, total) => {
    const sin = productos.filter((p) => !p.precio_usd && p.cantidad);
    if (!sin.length || !num(total)) return productos;
    const resto = num(total) - productos.reduce((t, p) => t + (p.precio_usd ? p.precio_usd * (p.cantidad || 1) : 0), 0);
    const unidades = sin.reduce((t, p) => t + p.cantidad, 0);
    if (!(resto > 0) || !(unidades > 0)) return productos;
    const unit = Math.round((resto / unidades) * 10000) / 10000;
    promediados.push(nombre);
    return productos.map((p) => (!p.precio_usd && p.cantidad ? { ...p, precio_usd: unit } : p));
  };
  // Una opción que repite una importación sale de esa importación multiplicada (lo arma el sistema).
  const ncm = {}; let baseOp = null;
  const opciones = (Array.isArray(d.opciones) ? d.opciones : []).map((o, i) => {
    const nombre = String(o.nombre || "").trim().slice(0, 40) || `Opción ${i + 1}`;
    const op = imps.find((x) => x.operation_code === String(o.base_operacion || "").trim().toUpperCase());
    if (op && op.items.length) {
      const factor = Math.min(1000, num(o.factor) || 1), e = escalarImportacion(op, factor);
      Object.assign(ncm, e.ncm); baseOp = baseOp || op;
      return { nombre, productos: e.productos.slice(0, 30), bultos: e.bultos.slice(0, 30), base: { codigo: op.operation_code, factor: Math.round(factor * 100) / 100, via: viaDe(op.channel) } };
    }
    return { nombre, productos: completar(nombre, prodDe(o.productos), o.total_usd), bultos: bultoDe(o.bultos), base: null };
  }).filter((o) => o.productos.length).slice(0, 6);
  // Chat sin vincular: la cuenta de la importación que se tomó, o la que el modelo dio por segura,
  // queda puesta (avisando); las demás se proponen para elegir.
  const segura = c ? null : cands.find((x) => x.id === baseOp?.client_id) || (d.cuenta_segura === true ? cands.find((x) => x.code && x.code === String(d.cuenta || "").trim().toUpperCase()) : null) || null;
  if (segura) Object.assign(cliente, { id: segura.id, code: segura.code, nombre: segura.nombre, regimen: segura.regimen, propuesto: true, motivo: segura.motivo });
  const sugerida = String(d.cuenta || "").trim().toUpperCase();
  const candidatos = cands.filter((x) => x.id !== segura?.id).sort((a, b) => (b.code === sugerida) - (a.code === sugerida)).map((x) => ({ id: x.id, code: x.code, nombre: x.nombre, regimen: x.regimen, motivo: x.motivo, importaciones: x.importaciones }));
  const sinPrecio = opciones.some((o) => o.productos.some((p) => !p.precio_usd));
  const { productos, bultos } = opciones[0] || { productos: [], bultos: [] };
  if (!cliente.id && ["responsable_inscripto", "monotributo"].includes(d.regimen)) cliente.regimen = d.regimen;
  const origen = baseOp ? (baseOp.origin === "USA" ? "USA" : "China") : d.origen === "USA" ? "USA" : "China";
  return Response.json({ ok: true, cliente, candidatos, via: ["aereo", "maritimo"].includes(d.via) ? d.via : null, ncm, origen, bateria: d.bateria === true || !!baseOp?.has_battery, marca: d.marca === true, productos, bultos, opciones, falta: [...(Array.isArray(d.falta) ? d.falta : []).map((x) => String(x).slice(0, 120)).filter((x) => sinPrecio || !/precio/i.test(x)), ...(promediados.length ? [`precio por variante en ${promediados.join(" y ")} (puse el promedio para que cierre el total)`] : [])].slice(0, 8), mensajes: msgs.length, adjuntos });
}
