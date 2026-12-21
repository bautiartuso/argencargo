// POST /api/ncm
// Body: { description }
// Devuelve: { ncm_code, ncm_description, import_duty_rate, statistics_rate, iva_rate, intervention: {required, types, reason}, source }

import { callClaudeText, callClaudeVision } from "../../../lib/anthropic";
import { payloadVerificado } from "../../../lib/auth-server";
import { limitar } from "../../../lib/ratelimit";
import { familiaDe, familiaParecida } from "../../../lib/ncm-familia";
import { contactoAlimentos } from "../../../lib/contacto-alimentos";

// Margen para los reintentos con backoff ante overload (529) de la API.
export const maxDuration = 60;

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5oZnNsdml4aGxiaXlmbWVkbWJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU4MzM5NjEsImV4cCI6MjA5MTQwOTk2MX0.5TDSTpaPBHDGc2ML5u-UT3ct8_a4rwy6SSEQkbJy3cY";

// ── Memoria de clasificaciones (17/09/2026) ─────────────────────────────────
// La misma descripción se clasificaba de nuevo cada vez: 938 llamadas a Opus en 11 días.
// Se guarda SOLO el código; las alícuotas, la intervención y el antidumping se recalculan
// siempre, así una corrección en la base se refleja al instante.
// Las funciones son security definer y solo para service_role (con la clave pública, un
// tercero podría envenenar el caché y cambiarle los derechos a un cliente).
async function rpcCache(fn, body) {
  const key = process.env.SUPABASE_SERVICE_ROLE;
  if (!key) return null;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(body),
    });
    if (!r.ok) return null;
    const t = await r.text();
    try { return JSON.parse(t); } catch { return null; }
  } catch { return null; }
}
const cacheBuscar  = (desc) => rpcCache("ncm_cache_buscar", { p_desc: desc });
const cacheGuardar = (desc, ncm, src) => rpcCache("ncm_cache_guardar", { p_desc: desc, p_ncm: ncm, p_source: src || "claude" });

// ── Familias de mercadería (20/11/2026): ver lib/ncm-familia.js ───────────────────────────────
// Todas las variantes de un mismo producto (otra medida, otro color, otro modelo) llevan la misma
// posición. Con la clave de servicio: nadie de afuera puede cambiarle la posición a una familia.
const svcH = () => { const key = process.env.SUPABASE_SERVICE_ROLE; return key ? { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" } : null; };
let _famCache = { at: 0, rows: [] };
async function familiaBuscar(fam, { fresco = false } = {}) {
  const h = svcH(); if (!h || !fam) return null;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/ncm_familias?familia=eq.${encodeURIComponent(fam)}&select=ncm_code&limit=1`, { headers: h, cache: "no-store" });
    const d = await r.json();
    if (Array.isArray(d) && d[0]?.ncm_code) return { ncm: d[0].ncm_code, exacta: true };
    if (fresco || Date.now() - _famCache.at > 30000) {
      const todas = [];
      for (let desde = 0; desde < 20000; desde += 1000) {
        const rr = await fetch(`${SB_URL}/rest/v1/ncm_familias?select=familia,ncm_code&order=created_at.asc,familia.asc&offset=${desde}&limit=1000`, { headers: h, cache: "no-store" });
        const dd = await rr.json(); if (!Array.isArray(dd)) break;
        todas.push(...dd); if (dd.length < 1000) break;
      }
      _famCache = { at: Date.now(), rows: todas };
    }
    const p = familiaParecida(fam, _famCache.rows);
    return p ? { ncm: p.ncm_code, exacta: false } : null;
  } catch { return null; }
}
// Deja fijada la posición de la familia y devuelve la que quedó: si otra variante la fijó un
// instante antes (renglones de la misma lista, en paralelo), gana aquélla.
async function familiaFijar(fam, ncm, desc) {
  if (!fam || !ncm) return ncm || null;
  const v = await rpcCache("ncm_familia_fijar", { p_familia: fam, p_ncm: ncm, p_desc: desc || null });
  return typeof v === "string" && v ? v : ncm;
}

async function searchDB(ncmCode) {
  let r = await fetch(`${SB_URL}/rest/v1/ncm_database?ncm_code=eq.${ncmCode}&select=ncm_code,description,die,te,iva,iva_nota&order=die.desc.nullslast&limit=5`, { headers: { apikey: SB_KEY } });
  let d = await r.json();
  if (Array.isArray(d) && d.length > 0) return d;
  const prefix6 = ncmCode.substring(0, 7);
  r = await fetch(`${SB_URL}/rest/v1/ncm_database?ncm_code=like.${prefix6}*&select=ncm_code,description,die,te,iva,iva_nota&limit=10`, { headers: { apikey: SB_KEY } });
  d = await r.json();
  if (Array.isArray(d) && d.length > 0) return d;
  const prefix4 = ncmCode.substring(0, 4);
  r = await fetch(`${SB_URL}/rest/v1/ncm_database?ncm_code=like.${prefix4}*&select=ncm_code,description,die,te,iva,iva_nota&limit=10`, { headers: { apikey: SB_KEY } });
  d = await r.json();
  return Array.isArray(d) ? d : [];
}

function pickBest(results, fallbackIntervention = null) {
  const byCode = {};
  results.forEach(r => {
    if (!byCode[r.ncm_code] || r.die > byCode[r.ncm_code].die) byCode[r.ncm_code] = r;
  });
  const best = Object.values(byCode)[0];
  const aperturas = [...new Set(results.filter((r) => r.ncm_code === best.ncm_code).map((r) => String(r.description || "").trim()).filter(Boolean))];
  return {
    ncm_code: best.ncm_code,
    ncm_description: aperturas.slice(0, 3).join(" · ") || best.description,
    import_duty_rate: best.die,
    statistics_rate: Math.min(best.te, 3),
    iva_rate: best.iva ?? 21,
    iva_nota: best.iva_nota || null, // excepción de la planilla de bienes de capital ("excepto sus partes"...)
    intervention: fallbackIntervention || { required: false, types: [], reason: null },
    source: "database",
  };
}

const SYSTEM_PROMPT = `Sos un despachante de aduana argentino experto en clasificación arancelaria NCM (Nomenclatura Común del Mercosur) y en regímenes de intervención de organismos.

El usuario importa productos desde China/USA para reventa en Argentina. Tu trabajo:

1. Devolver el código NCM más probable (formato XXXX.XX.XX, 8 dígitos).
2. Detectar si el producto requiere INTERVENCIÓN de algún organismo. SOLO considerá:
   - ANMAT: medicamentos, suplementos dietarios, productos médicos, cosméticos, productos de higiene personal
   - INAL: alimentos, bebidas, productos en contacto con alimentos o bebidas (vajilla, utensilios, recipientes herméticos, botellas y recipientes para tomar: botellas deportivas, soft flasks, termos, vasos, bolsas de hidratación)
   - ENACOM: equipos con WiFi, Bluetooth, RF (router, celular, smartwatch con conectividad, parlante bluetooth, micrófonos inalámbricos, drones con telemetría)
   - SENASA: productos de origen animal o vegetal sin procesar (semillas, mascotas, alimento animal)
   - INTI: cuando aplica (raro, mayormente para certificación de algunos productos industriales)

   NO INCLUYAS jamás "Seguridad Eléctrica", "LCM", "Resolución 169/2018" ni nada relacionado a seguridad eléctrica — el usuario NO opera bajo ese régimen.

   REGLA CLAVE sobre ANMAT (evitá falsos positivos): un producto es "producto médico" SOLO si su finalidad es diagnosticar, tratar, monitorear o estar en contacto terapéutico con el paciente (ej: tensiómetro, oxímetro, electroestimulador TENS/EMS, termómetro clínico corporal, nebulizador, vendas/ortesis con finalidad médica declarada).
   NO son producto médico (NO marques ANMAT) los CONTENEDORES Y ACCESORIOS aunque sirvan para guardar o transportar medicación, ni aunque incluyan gel refrigerante o un display de temperatura del propio estuche:
   - estuches / neceseres / organizadores / conservadoras portátiles / "cooler case" / "insulin case" / "pill organizer / pastillero" → son contenedores, NO productos médicos.
   - gel pack / cooling gel / ice pack → accesorio de frío, NO producto médico.
   - termómetro que mide la temperatura del estuche/ambiente (no la corporal) → NO es producto médico.
   El gel "para mantener frío" NO es "uso terapéutico". Si el objeto es esencialmente un estuche/caja/bolso, clasificá por el estuche y NO marques intervención, aunque el nombre comercial mencione insulina, medicación o uso médico.

3. Leé la descripción como lo que ES el producto, no palabra por palabra. Muchas descripciones vienen de proveedores chinos o de traducciones automáticas y usan palabras equivocadas: "carpet" puede ser una CARPETA (folder/binder) y no una alfombra, "hinge" puede ser un COLGANTE y no una bisagra, "sheet" puede ser un folio/funda. Usá el contexto de los demás datos (material, medidas A4/A5, "keychain", "cards", "stickers") para entender qué es. Si hay dos lecturas posibles, elegí la que tiene sentido para un importador que revende mercadería chica, no la literal.

4. Coherencia antes de responder: chequeá que el capítulo y la partida describan ESE producto y SU uso.
   - 3918 es SOLO revestimientos de pisos, paredes o techos. Carpetas, folios, fundas y útiles de oficina/escolares de plástico van en 3926.10.00.
   - 8302 es SOLO herrajes y guarniciones de METAL común (bisagras, cerraduras de muebles). Un llavero o colgante de peluche/tela NO va ahí (textil confeccionado 6307.90.90).
   - 4202.31/.32/.39 dependen de la superficie exterior: .31 cuero, .32 plástico o textil. Bolsos de mano / de hombro de textil → 4202.22.20; de plástico → 4202.22.10.
   - Bolsas de embalaje: polietileno 3923.21, polipropileno/OPP 3923.29.90.
   - Álbumes de fotos o figuritas → 4820.50.00; stickers impresos → 4911.91.00.
   - El ENVASE va con la mercadería (RGI 5): un "maletín de 300 fichas de poker" es un juego de poker en su maletín, NO un maletín (4202). Un "estuche con dados", "caja con naipes", "bolso con set de mate" se clasifican por lo que contienen.
   - Juegos de casino: sets de poker, fichas de poker/casino, ruletas, dados, cubiletes → 9504.90.90 ("Juegos de casino"). Naipes SOLOS → 9504.40.00. Tapete, paño, alfombra o mat de poker/ruleta/blackjack → 9504.90.90 (accesorio del juego), NUNCA 5701-5705 (alfombras para el piso).
   - 9504.90.10 son juegos de bolos automáticos (bowling): NO lo uses para otra cosa del 9504.
   - Nunca devuelvas una posición que termina en ".00" cuando la subpartida tiene aperturas (ej. 9504.90.00 no existe: es 9504.90.10 o 9504.90.90). Elegí siempre la apertura de 8 dígitos real.
   - Productos iguales con distinta variante (300 vs 500 fichas, negro vs blanco, 10" vs 12") son la MISMA posición.

5. Reglas de clasificación específicas (overrides):
   - auriculares (bluetooth, TWS, inalámbricos, headphones, earbuds) → 8518.30.00 (NO 8517)
   - almohadillas / earpads / ear tips / cushions / repuestos o partes de auriculares → 8518.90.90 (partes, DIE 16 %), NUNCA 8518.30.00 aunque la descripción nombre el modelo del auricular
   - parlantes/altavoces → 8518.22.00
   - fundas de celular silicona/TPU → 3926.90.90 (NO clasificar como telecom)
   - smartwatch → 8517.62.72
   - intercomunicador / intercom Bluetooth para casco de moto o bici → 8517.62.56 "Intercomunicadores" (NO 8517.62.59/.72/.99 ni 8518)
   - protector pantalla vidrio → 7007.19.00
   - cargador USB → 8504.40.90
   - power bank → 8507.60.00
   - zapatillas deportivas → 6404.11.00
   - jabonera plástica/organizador baño/cocina → 3924.90.00 (sin intervención)
   - estuche / neceser / organizador / conservadora portátil / cooler case / insulin case (superficie exterior de plástico o textil) → 4202.92.00 (SIN intervención, aunque incluya gel pack o termómetro del estuche)

FORMATO DE SALIDA (JSON estricto, sin markdown):
{
  "ncm_code": "XXXX.XX.XX",
  "intervention": {
    "required": boolean,
    "types": ["ANMAT" | "INAL" | "ENACOM" | "SENASA" | "INTI"],
    "reason": "explicación corta o null si no aplica"
  }
}`;

// La IA a veces devuelve una subpartida sin apertura (9504.90.00) o una apertura inexistente. Antes
// se tomaba la primera fila del prefijo (9504.90.10, bowling, 0 %) sin mirar. Ahora se le muestran
// las aperturas reales de 8 dígitos que cuelgan de ese prefijo y elige una (19/10/2026).
async function elegirAperturaReal(description, ncmCode) {
  try {
    const filas = await searchDB(ncmCode);
    if (!filas.length || filas.some((f) => f.ncm_code === ncmCode)) return null;
    const porCodigo = {};
    filas.forEach((f) => { (porCodigo[f.ncm_code] = porCodigo[f.ncm_code] || new Set()).add(String(f.description || "").trim()); });
    const codigos = Object.keys(porCodigo);
    if (codigos.length === 1) return { ncm_code: codigos[0] };
    const lista = codigos.map((c) => `${c}: ${[...porCodigo[c]].filter(Boolean).slice(0, 6).join(" · ")}`).join("\n");
    const text = await callClaudeText({
      system: SYSTEM_PROMPT,
      user: `Mercadería: "${description}".\nLa posición ${ncmCode} no existe como apertura de 8 dígitos. Las aperturas reales disponibles son:\n${lista}\nElegí la que corresponde a esta mercadería (o, si ninguna corresponde, la posición correcta de otra partida). Mismo formato JSON.`,
      max_tokens: 400,
    });
    return parseClaudeResponse(text);
  } catch { return null; }
}

async function classifyWithClaude(description, hint) {
  // hint: posición arancelaria sugerida por el cliente (muchas veces la que le pasó el proveedor,
  // que NO necesariamente es correcta para Argentina). La IA la evalúa, no la copia.
  const hintTxt = hint
    ? `\nEl cliente sugiere la posición ${hint} (suele ser el HS code que le pasó el proveedor). Tomala MUY en cuenta: si es una posición razonable para esta mercadería según la nomenclatura del Mercosur, devolvela (completando los 8 dígitos si faltan); solo cambiala si claramente describe otra cosa, y en ese caso devolvé la correcta. Agregá al JSON el campo "hint_note": una frase corta (máx. 140 caracteres, en español) que diga si la posición sugerida es correcta o por qué no.`
    : "";
  const text = await callClaudeText({
    system: SYSTEM_PROMPT,
    user: `Clasificá: "${description}"${hintTxt}`,
    max_tokens: 500,
  });
  return parseClaudeResponse(text);
}

// Segunda mirada (11/10/2026): con el código elegido, se le muestran a la IA las aperturas reales
// de esa posición en la base (ej. 3918.10.00 → "Losetas · Rollos · Para paredes o techos"). Si no
// describen la mercadería, corrige. Así no vuelve a pasar "carpetas de anillas" → pisos de plástico.
async function verificarConBase(description, ncmCode, hint) {
  try {
    const filas = await searchDB(ncmCode);
    const exactas = filas.filter((f) => f.ncm_code === ncmCode).map((f) => String(f.description || "").trim()).filter(Boolean);
    if (!exactas.length) return null;
    const ap = [...new Set(exactas)].slice(0, 12).join(" · ");
    const text = await callClaudeText({
      system: SYSTEM_PROMPT,
      user: `Mercadería: "${description}"${hint ? ` (el cliente sugirió ${hint})` : ""}.\nSe propuso la posición ${ncmCode}, cuyas aperturas en la nomenclatura son: ${ap}.\n¿Esa posición corresponde a esta mercadería? Si sí, devolvé el mismo código. Si no (por ejemplo porque las aperturas describen otro tipo de producto o de material), devolvé la posición correcta. Mismo formato JSON.`,
      max_tokens: 400,
    });
    const r = parseClaudeResponse(text);
    return r?.ncm_code && r.ncm_code !== ncmCode ? r : null;
  } catch { return null; }
}

async function classifyWithClaudeVision(imageBase64, description, mimeHint) {
  // Imagen en base64 (con o sin prefijo data:). Si tiene prefijo lo limpiamos.
  const cleanB64 = imageBase64.replace(/^data:image\/[a-z]+;base64,/, "");
  // Prioridad: mime del front (image_mime) > prefijo data: en el b64 > fallback jpeg.
  const mediaType =
    (mimeHint && /^image\/(png|jpeg|jpg|gif|webp)$/.test(mimeHint) ? (mimeHint === "image/jpg" ? "image/jpeg" : mimeHint) : null) ||
    imageBase64.match(/^data:(image\/[a-z]+);base64,/)?.[1] ||
    "image/jpeg";
  const userPrompt = description?.trim()
    ? `Analizá la foto del producto y clasificá. Descripción adicional del usuario: "${description}"`
    : `Analizá la foto del producto y clasificá. No hay descripción adicional, basate solo en la imagen.`;
  const text = await callClaudeVision({
    system: SYSTEM_PROMPT_VISION,
    prompt: userPrompt,
    images: [cleanB64],
    media_type: mediaType,
    max_tokens: 600,
  });
  const parsed = parseClaudeResponse(text);
  if (!parsed) return null;
  // Vision también devuelve guess_description (descripción comercial breve)
  return parsed;
}

// Revisión de intervenciones en lote (02/12/2026, "Revisar intervenciones" del vuelo): la posición ya
// está decidida; la IA lee la DESCRIPCIÓN de cada producto y dice si lleva intervención. Una sola
// llamada para toda la lista. Devuelve un mapa índice → { required, types, reason }.
const CRITERIO_INTERVENCION = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf("2. Detectar"), SYSTEM_PROMPT.indexOf("3. Leé")).replace(/^2\. /, "");
const ORGANISMOS = ["ANMAT", "INAL", "ENACOM", "SENASA", "INTI"];
async function intervencionesPorDescripcion(lista) {
  const out = {};
  for (let i = 0; i < lista.length; i += 40) {
    const tanda = lista.slice(i, i + 40);
    const text = await callClaudeText({
      system: `Sos un despachante de aduana argentino. Te paso productos importados desde China con su posición NCM ya decidida. NO reclasifiques: para cada uno decí solo si lleva intervención de un organismo, mirando qué ES el producto según su descripción.\n\n${CRITERIO_INTERVENCION}\nRespondé SOLO un JSON (sin markdown): un array con un objeto por producto, {"n": número, "required": boolean, "types": [organismos], "reason": "explicación corta o null"}.`,
      user: tanda.map((x, k) => `${k + 1}. [${x.ncm || "sin posición"}] ${String(x.description || "").slice(0, 300)}`).join("\n"),
      max_tokens: 4000,
    });
    let arr = null;
    try { arr = JSON.parse(String(text).replace(/```json\s*|\s*```/g, "").trim()); } catch { const m = String(text).match(/\[[\s\S]*\]/); if (m) try { arr = JSON.parse(m[0]); } catch {} }
    if (!Array.isArray(arr)) throw new Error("la IA no devolvió la lista de intervenciones");
    for (const r of arr) {
      const k = Number(r?.n) - 1; if (!(k >= 0 && k < tanda.length)) continue;
      const types = (Array.isArray(r.types) ? r.types : []).map((t) => String(t).toUpperCase()).filter((t) => ORGANISMOS.includes(t));
      out[i + k] = { required: !!r.required && types.length > 0, types, reason: r.reason ? String(r.reason).slice(0, 300) : null };
    }
  }
  return out;
}

function parseClaudeResponse(text) {
  let json;
  try {
    const cleaned = text.replace(/```json\s*|\s*```/g, "").trim();
    json = JSON.parse(cleaned);
  } catch (e) {
    const m = text.match(/\d{4}\.\d{2}\.\d{2}/);
    return m ? { ncm_code: m[0], intervention: { required: false, types: [], reason: null } } : null;
  }
  if (!json?.ncm_code || !/^\d{4}\.\d{2}\.\d{2}$/.test(json.ncm_code)) return null;
  return json;
}

// Prompt extendido para vision: pedimos también la descripción comercial detectada
const SYSTEM_PROMPT_VISION = SYSTEM_PROMPT.replace(
  "FORMATO DE SALIDA (JSON estricto, sin markdown):",
  `Cuando analizás una FOTO, primero identificá el producto observando: forma, color, packaging, marca visible, etiquetas, contexto. Después clasificá según las reglas anteriores.

FORMATO DE SALIDA (JSON estricto, sin markdown):`
).replace(
  '"ncm_code": "XXXX.XX.XX",',
  '"ncm_code": "XXXX.XX.XX",\n  "guess_description": "descripción comercial breve del producto detectado (max 80 chars, en español)",'
);

// Manual overrides para productos que la IA suele errar
const OVERRIDES = [
  // Intercomunicadores Bluetooth de casco (22/10/2026, Bautista): 8517.62.56 "Intercomunicadores" (DIE 20, TE 3).
  // La IA los repartía entre 8517.62.59/.72/.99 (DIE 0) y hasta 8518 auriculares (AC-0085/0214/0321).
  // Los porteros / timbres con video no son esto.
  { keywords: ["intercomunicador", "intercom", "interphone"], exclude: ["doorbell", "portero", "timbre", "video door"], ncm: "8517.62.56", desc: "Intercomunicadores", die: 20, te: 3, intervention: { required: true, types: ["ENACOM"], reason: "Equipo Bluetooth — homologación ENACOM" } },
  // Almohadillas / earpads / ear tips / repuestos de auriculares (05/11/2026, Bautista): 8518.90.90 "Partes"
  // (DIE 16, TE 3), NUNCA 8518.30.00 auriculares (35 %). La IA repartía la misma lista entre las dos
  // (AC-0256, AC-0283, AC-0369). Va antes que "auriculares" porque "headphone pad" también lo nombra. Sin ENACOM.
  { keywords: ["earpad", "ear pad", "ear-pad", "ear cushion", "earcushion", "ear tip", "eartip", "headphone pad", "headphone cushion", "headband pad", "headband cushion", "almohadilla de auricular", "almohadillas de auricular", "almohadilla para auricular", "almohadillas para auricular", "almohadilla auricular", "almohadillas auricular", "repuesto de auricular", "repuesto auricular"], ncm: "8518.90.90", desc: "Partes de auriculares (almohadillas)", die: 16, te: 3, intervention: { required: false, types: [], reason: null } },
  { keywords: ["auricular", "headphone", "earphone", "earbuds", "earbud", "tws", "headset", "auriculares"], ncm: "8518.30.00", desc: "Auriculares", die: 35, te: 3, intervention: { required: true, types: ["ENACOM"], reason: "Inalámbrico o bluetooth — homologación ENACOM" } },
  { keywords: ["parlante", "altavoz", "speaker", "bocina", "boombox"], ncm: "8518.22.00", desc: "Altavoces/Parlantes", die: 35, te: 3, intervention: { required: false, types: [], reason: null } },
  // Sets de poker, fichas de casino y sus tapetes: todo 9504.90.90 "Juegos de casino" (19/10/2026: la IA
  // repartía la misma cotización entre 4202 maletines, 9504.40 naipes, 9504.90.10 bowling y 5703 alfombras).
  { keywords: ["poker", "póker", "fichas de casino", "ruleta", "blackjack", "texas hold"], ncm: "9504.90.90", desc: "Juegos de casino", die: 20, te: 3, intervention: { required: false, types: [], reason: null } },
  // Masajeadores y juguetes sexuales con motor: siempre 9019.10.00 "Aparatos de masaje" (DIE 12,6 %, TE 0,
  // IVA 10,5 %), como se despacharon siempre (AC-0084/0125/0204/0318…). La IA los mandaba a 8543.70.99
  // "aparatos eléctricos con función propia" con IVA 21 % (AC-0298, 20/10/2026). Sin ANMAT: no son producto médico.
  { keywords: ["vibrador", "vibrator", "masajeador", "massager", "massage gun", "sex toy", "sextoy", "juguete sexual", "dildo", "love egg", "anal plug", "plug anal", "butt plug", "succionador", "sucking toy", "bomba peneana", "penis pump", "penis sleeve", "masturbador", "masturbator", "clitoral", "clitoris", "g-spot", "rabbit vibrat"], ncm: "9019.10.00", desc: "Aparatos de masaje", die: 12.6, te: 0, iva: 10.5, intervention: { required: false, types: [], reason: null } },
];

// IVA real de una posición según ncm_database (10,5 % en 374 posiciones, p. ej. 9019.10.00 masajeadores).
// Los overrides no lo traen escrito: antes salía 21 fijo y los masajeadores quedaban con IVA 21 (04/11/2026).
async function ivaDeBase(ncm) {
  try { const r = await searchDB(ncm); const ex = r.find((x) => x.ncm_code === ncm) || r[0]; if (ex && ex.iva != null) return Number(ex.iva); } catch {}
  return 21;
}

async function checkOverride(description) {
  const lower = description.toLowerCase();
  for (const ov of OVERRIDES) {
    if (ov.keywords.some(k => lower.includes(k)) && !(ov.exclude || []).some(k => lower.includes(k))) {
      return { ncm_code: ov.ncm, ncm_description: ov.desc, import_duty_rate: ov.die, statistics_rate: ov.te, iva_rate: ov.iva ?? (await ivaDeBase(ov.ncm)), intervention: ov.intervention, source: "override" };
    }
  }
  return null;
}

// Intervención FORZADA por prefijo de NCM (la IA suele subdetectarlas,
// especialmente en productos médicos disfrazados de wellness).
// Si la IA marcó algo más fuerte (más tipos), respetamos lo suyo + agregamos.
// La misma lista vive en la base (tabla ncm_intervenciones, trigger trg_flag_intervencion sobre
// operation_items, 21/12/2026): marca el producto aunque la posición se guarde sin pasar por acá.
// Si se cambia una regla acá, cambiarla también en esa tabla.
const NCM_INTERVENTION_RULES = [
  // Anteojos (18/12/2026). Los de sol sin graduación tienen régimen propio de ANMAT (Disp. 562/2019:
  // importador inscripto + autorización de importación); los correctores y pregraduados y las lentes son
  // producto médico (Disp. 2318/02). Antiparras de esquí/deporte y de protección laboral quedan afuera:
  // en el resto de la 9004 y en los armazones (9003) decide la descripción, más abajo.
  { prefix: "9004.10", types: ["ANMAT"], reason: "Anteojos de sol — inscripción y autorización de importación de ANMAT (Disp. 562/2019)" },
  { prefix: "9004.90.10", types: ["ANMAT"], reason: "Anteojos correctores o pregraduados — producto médico, ANMAT (Disp. 2318/02)" },
  { prefix: "9001.30", types: ["ANMAT"], reason: "Lentes de contacto — producto médico, ANMAT (Disp. 2318/02)" },
  { prefix: "9001.40", types: ["ANMAT"], reason: "Lentes para anteojos — producto médico, ANMAT (Disp. 2318/02)" },
  { prefix: "9001.50", types: ["ANMAT"], reason: "Lentes para anteojos — producto médico, ANMAT (Disp. 2318/02)" },
  // Capítulo 90 — Instrumentos y aparatos médicos: TODOS llevan ANMAT.
  { prefix: "9018", types: ["ANMAT"], reason: "Instrumental médico-quirúrgico (Cap. 9018) — registro ANMAT obligatorio (Disp. 2318/02)" },
  { prefix: "9019", types: ["ANMAT"], reason: "Aparatos de mecanoterapia / masaje / respiración médica (Cap. 9019) — registro ANMAT obligatorio" },
  { prefix: "9020", types: ["ANMAT"], reason: "Aparatos respiratorios y máscaras (Cap. 9020) — registro ANMAT obligatorio" },
  { prefix: "9021", types: ["ANMAT"], reason: "Ortopedia / prótesis / audífonos / fajas médicas (Cap. 9021) — registro ANMAT obligatorio (Disp. 2318/02)" },
  { prefix: "9022", types: ["ANMAT"], reason: "Aparatos de rayos X / radiaciones (Cap. 9022) — registro ANMAT obligatorio" },
  // Capítulo 30 — Productos farmacéuticos
  { prefix: "3003", types: ["ANMAT"], reason: "Medicamentos no acondicionados para venta minorista — ANMAT" },
  { prefix: "3004", types: ["ANMAT"], reason: "Medicamentos acondicionados para venta minorista — ANMAT" },
  { prefix: "3005", types: ["ANMAT"], reason: "Guatas, gasas, vendas y artículos análogos acondicionados para uso médico — ANMAT" },
  { prefix: "3006", types: ["ANMAT"], reason: "Preparaciones y artículos farmacéuticos diversos — ANMAT" },
  // Cosméticos y perfumería — ANMAT (Disp. 1110/99)
  { prefix: "3303", types: ["ANMAT"], reason: "Perfumes y aguas de tocador — ANMAT cosmético" },
  { prefix: "3304", types: ["ANMAT"], reason: "Preparaciones de belleza/maquillaje/cuidado de piel — ANMAT cosmético" },
  { prefix: "3305", types: ["ANMAT"], reason: "Preparaciones capilares — ANMAT cosmético" },
  { prefix: "3306", types: ["ANMAT"], reason: "Higiene bucodental — ANMAT cosmético" },
  { prefix: "3307", types: ["ANMAT"], reason: "Preparaciones de afeitar / desodorantes / sales de baño — ANMAT cosmético" },
  // Alimentos — INAL (Instituto Nacional de Alimentos, dentro de ANMAT)
  // Capítulos enteros: lácteos, carnes, pescados, granos, harinas, aceites, conservas, bebidas, preparaciones alimenticias.
  { prefix: "04", types: ["INAL"], reason: "Productos lácteos / huevos / miel (Cap. 04) — INAL" },
  { prefix: "07", types: ["INAL"], reason: "Hortalizas comestibles (Cap. 07) — INAL" },
  { prefix: "08", types: ["INAL"], reason: "Frutas comestibles (Cap. 08) — INAL" },
  { prefix: "09", types: ["INAL"], reason: "Café / té / yerba / especias (Cap. 09) — INAL" },
  { prefix: "11", types: ["INAL"], reason: "Productos de molinería / harinas / almidones (Cap. 11) — INAL" },
  { prefix: "15", types: ["INAL"], reason: "Grasas y aceites comestibles (Cap. 15) — INAL" },
  { prefix: "16", types: ["INAL"], reason: "Preparaciones de carne / pescado (Cap. 16) — INAL" },
  { prefix: "17", types: ["INAL"], reason: "Azúcares y artículos de confitería (Cap. 17) — INAL" },
  { prefix: "18", types: ["INAL"], reason: "Cacao y sus preparaciones (Cap. 18) — INAL" },
  { prefix: "19", types: ["INAL"], reason: "Preparaciones a base de cereales / harina / leche (Cap. 19) — INAL" },
  { prefix: "20", types: ["INAL"], reason: "Preparaciones de hortalizas / frutas (Cap. 20) — INAL" },
  { prefix: "21", types: ["INAL"], reason: "Preparaciones alimenticias diversas (Cap. 21) — INAL" },
  { prefix: "22", types: ["INAL"], reason: "Bebidas, líquidos alcohólicos y vinagre (Cap. 22) — INAL" },
  // Suplementos dietarios: 2106 puntualmente puede pisar a ANMAT por dosificación,
  // pero el camino estándar es INAL — la regla por capítulo "21" ya lo cubre arriba.
  // ENACOM — telecomunicaciones inalámbricas
  { prefix: "8517.13", types: ["ENACOM"], reason: "Teléfonos móviles — homologación ENACOM" },
  { prefix: "8517.14", types: ["ENACOM"], reason: "Teléfonos móviles — homologación ENACOM" },
  { prefix: "8517.62", types: ["ENACOM"], reason: "Equipos de transmisión/recepción inalámbricos — homologación ENACOM" },
  { prefix: "8525.50", types: ["ENACOM"], reason: "Aparatos transmisores — homologación ENACOM" },
  { prefix: "8525.60", types: ["ENACOM"], reason: "Aparatos transmisores con receptor incorporado — homologación ENACOM" },
];

// Anteojos fuera de las posiciones de arriba (resto de la 9004 y armazones 9003): llevan ANMAT si la
// descripción dice que son de sol o con graduación. Los de esquí, deporte o protección laboral no.
const ANTEOJO_SOL = /\b(sun ?glass(es)?|de sol|para sol|solar(es)?|polari[sz]ad[oa]s?|polari[sz]ed|uv ?400)\b/;
const ANTEOJO_GRADUADO = /\b((pre)?graduad[oa]s?|con aumento|de lectura|para leer|reading glasses|readers|presbi[a-z]+|recetad[oa]s?|prescription|dioptr[a-z]+|correctiv[a-z]+|correctores?|oftalmic[oa]s?|ophthalmic)\b/;
const ANTEOJO_NO = /\b(ski|esqui|snow(board)?|nieve|goggles?|antiparras?|natacion|swim(ming)?|moto(cross)?|ciclismo|cycling|seguridad|safety|proteccion laboral|soldar|welding|juguete|toy|disfraz|cotillon)\b/;
function anteojos(code, description) {
  if (!/^900[34]/.test(code)) return null;
  const d = String(description || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (ANTEOJO_GRADUADO.test(d)) return { types: ["ANMAT"], reason: "Anteojos con graduación — producto médico, ANMAT (Disp. 2318/02)" };
  if (ANTEOJO_SOL.test(d) && !ANTEOJO_NO.test(d)) return { types: ["ANMAT"], reason: "Anteojos de sol — inscripción y autorización de importación de ANMAT (Disp. 562/2019)" };
  return null;
}

// Juguetes sexuales: van por 9019.10.00 pero no son producto médico, no llevan ANMAT (21/12/2026). Los
// masajeadores y el resto de la 9019 sí. Es la misma expresión que ncm_intervenciones.excepto en la base.
const SEXUAL = /(vibrador|vibrator|sex ?toy|juguetes? sexual|dildo|consolador|love egg|\banal\b|butt plug|succionador|sucking|licking|bomba peneana|penis|peneano|masturba|clitor|g[- ]?spot|er[oó]tic|adult toy)/i;
function enforceInterventionByNcm(ncm_code, currentIntervention, description) {
  if (!ncm_code) return currentIntervention;
  const code = String(ncm_code).replace(/\s/g, "");
  for (const rule of NCM_INTERVENTION_RULES) {
    if (code.startsWith(rule.prefix)) {
      if (rule.prefix === "9019" && SEXUAL.test(String(description || ""))) break;
      const prevTypes = Array.isArray(currentIntervention?.types) ? currentIntervention.types : [];
      const merged = Array.from(new Set([...prevTypes, ...rule.types]));
      const prevReason = currentIntervention?.reason?.trim();
      const reason = prevReason && !prevReason.includes(rule.reason) ? `${rule.reason} · ${prevReason}` : rule.reason;
      return { required: true, types: merged, reason };
    }
  }
  const an = anteojos(code, description);
  if (an) {
    const prevTypes = Array.isArray(currentIntervention?.types) ? currentIntervention.types : [];
    const prevReason = currentIntervention?.reason?.trim();
    return { required: true, types: Array.from(new Set([...prevTypes, ...an.types])), reason: prevReason && !prevTypes.includes("ANMAT") ? `${an.reason} · ${prevReason}` : (prevTypes.includes("ANMAT") && prevReason) || an.reason };
  }
  // Envases, vajilla y utensilios que tocan alimentos o bebidas: INAL (posición + descripción).
  const ca = contactoAlimentos(code, description);
  if (ca) {
    const prevTypes = Array.isArray(currentIntervention?.types) ? currentIntervention.types : [];
    const prevReason = currentIntervention?.reason?.trim();
    return { required: true, types: Array.from(new Set([...prevTypes, ...ca.types])), reason: prevReason && !prevTypes.includes("INAL") ? `${ca.reason} · ${prevReason}` : (prevTypes.includes("INAL") && prevReason) || ca.reason };
  }
  return currentIntervention || { required: false, types: [], reason: null };
}


// Alerta antidumping (tabla antidumping_ncm, editable): si el NCM cae en un prefijo con medida
// para origen China, la respuesta trae { antidumping: { producto, nota, medida_tipo, valor, unidad,
// resolucion, medidaTexto } } para que las calculadoras y la op muestren QUE producto y CUANTO.
// valor null = la medida existe pero todavia no se cargo su monto (hay que verificarlo en la norma).
// Best effort: si falla la consulta, no bloquea la clasificación.
// Texto corto de la medida para mostrar al lado del producto: "USD 15,75/par (valor criterio)".
// Si el monto no esta cargado lo dice explicitamente en lugar de fingir un numero.
const TIPO_MEDIDA = { derecho_especifico: "derecho específico", valor_criterio: "valor criterio", ad_valorem: "ad valorem" };
function textoMedida(a) {
  if (a.valor == null) return "monto sin cargar — verificar en la norma";
  const n = Number(a.valor).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const u = a.unidad || "";
  const monto = u === "%" ? `${n}%` : (u.startsWith("USD") ? `USD ${n}${u.replace("USD", "")}` : `${n} ${u}`);
  const tipo = TIPO_MEDIDA[a.medida_tipo] || a.medida_tipo;
  return tipo ? `${monto} (${tipo})` : monto;
}
// Impuestos internos (11/12/2026, tabla impuestos_internos_ncm): si la posición está en la lista, la
// respuesta trae internos_rate (tasa nominal que se suma al cálculo; 0 si la fila es "solo aviso") e
// internos: { producto, tasa, nota, solo_aviso } para mostrar el cartel. Viaja pegado al antidumping
// porque sale por los mismos caminos. Best effort: si falla la consulta no frena la clasificación.
let _intCache = { at: 0, rows: [] };
async function internosDeNcm(ncm) {
  try {
    const d = String(ncm || "").replace(/\D/g, "");
    if (d.length < 4) return null;
    if (Date.now() - _intCache.at > 5 * 60000) {
      const r = await fetch(`${SB_URL}/rest/v1/impuestos_internos_ncm?activo=eq.true&select=ncm_prefix,producto,tasa,nota,solo_aviso`, { cache: "no-store", headers: { apikey: SB_KEY } });
      _intCache = { at: Date.now(), rows: r.ok ? await r.json() : _intCache.rows };
    }
    const hit = _intCache.rows.map((a) => ({ ...a, p: String(a.ncm_prefix).replace(/\D/g, "") })).filter((a) => a.p && d.startsWith(a.p)).sort((a, b) => b.p.length - a.p.length)[0];
    return hit ? { producto: hit.producto, tasa: Number(hit.tasa), nota: hit.nota || "", solo_aviso: !!hit.solo_aviso } : null;
  } catch { return null; }
}
async function addInternos(obj) {
  if (!obj?.ncm_code) return obj;
  const i = await internosDeNcm(obj.ncm_code);
  return i ? { ...obj, internos_rate: i.solo_aviso ? 0 : i.tasa, internos: i } : { ...obj, internos_rate: 0 };
}
// solo_si (11/12/2026): hay medidas que caen en posiciones genéricas (los globos en "los demás
// juguetes"). Esas filas traen una expresión regular y solo aplican si la DESCRIPCIÓN nombra la
// mercadería; sin descripción no avisan. Misma regla que la función flag_antidumping de la base.
function adCoincide(patron, texto) {
  if (!patron || !String(patron).trim()) return true;
  try { return new RegExp(patron, "is").test(String(texto || "")); } catch { return true; }
}
let _adCache = { at: 0, rows: [] };
async function addAntidumping(obj0, descripcion) {
  const obj = await addInternos(obj0);
  try {
    if (!obj?.ncm_code) return obj;
    if (Date.now() - _adCache.at > 5 * 60000) {
      const r = await fetch(`${SB_URL}/rest/v1/antidumping_ncm?activo=eq.true&select=ncm_prefix,producto,nota,medida_tipo,valor,unidad,resolucion,vigencia_hasta,solo_si`, { headers: { apikey: SB_KEY } });
      _adCache = { at: Date.now(), rows: r.ok ? await r.json() : _adCache.rows };
    }
    const d = String(obj.ncm_code).replace(/\D/g, "");
    const hit = _adCache.rows.map((a) => ({ ...a, p: String(a.ncm_prefix).replace(/\D/g, "") })).filter((a) => a.p && d.startsWith(a.p) && adCoincide(a.solo_si, descripcion)).sort((a, b) => b.p.length - a.p.length)[0];
    if (!hit) return obj;
    return { ...obj, antidumping: {
      producto: hit.producto, nota: hit.nota || "",
      medida_tipo: hit.medida_tipo || null, valor: hit.valor != null ? Number(hit.valor) : null,
      unidad: hit.unidad || null, resolucion: hit.resolucion || null,
      medidaTexto: textoMedida(hit),
    } };
  } catch { return obj; }
}

// Dado un NCM, arma la respuesta completa con las alícuotas de la base, la intervención por
// prefijo y el antidumping. Es el paso que ANTES se hacía sólo después de llamar a la IA.
async function respuestaDeNcm(ncmCode, intervencionIA, extras, source, description) {
  const intervention = enforceInterventionByNcm(ncmCode, intervencionIA || { required: false, types: [], reason: null }, description);
  const results = await searchDB(ncmCode);
  if (results.length > 0) return await addAntidumping({ ...pickBest(results, intervention), ...extras, source }, description);
  return await addAntidumping({ ncm_code: ncmCode, ncm_description: null, import_duty_rate: 35, statistics_rate: 3, iva_rate: 21, intervention, ...extras, source }, description);
}

// ── Memoria del admin (20/10/2026) ───────────────────────────────────────────────────────────
// Cada vez que el admin corrige a mano la posición de un producto, queda guardada como
// "corregida por el admin". Antes de preguntarle a la IA se busca una descripción PARECIDA entre
// esas correcciones (misma mercadería con otro tamaño/color: "Tongue licking vibrator 116*41mm"
// vs "... 145*44mm") y se usa esa posición. Así el sistema clasifica como ya se despachó.
const normTokens = (d) => String(d || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9ñ ]+/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !/^\d+(mm|cm|m|kg|g|ml|l|w|v|mah|pcs|pc|x)$/.test(w) && !PALABRAS_VACIAS.has(w));
const PALABRAS_VACIAS = new Set(["con", "para", "the", "and", "with", "for", "size", "usb", "charging", "charge", "silicone", "abs", "color", "colores", "colors", "assorted", "tipo", "type", "set", "kit", "new", "los", "las", "del", "por", "una", "uno", "pcs"]);
async function memoriaAdmin(description) {
  const key = process.env.SUPABASE_SERVICE_ROLE; if (!key) return null;
  const mine = new Set(normTokens(description)); if (mine.size === 0) return null;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/ncm_cache?corrected_by_admin=eq.true&select=description,ncm_code&limit=2000`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const rows = await r.json(); if (!Array.isArray(rows)) return null;
    let best = null;
    for (const row of rows) {
      const theirs = new Set(normTokens(row.description)); if (!theirs.size) continue;
      let inter = 0; for (const w of mine) if (theirs.has(w)) inter++;
      const score = inter / Math.max(mine.size, theirs.size); // Jaccard aproximado
      const cubre = inter / Math.min(mine.size, theirs.size);  // la corta está contenida en la larga
      const s = Math.max(score, cubre >= 0.99 && inter >= 2 ? 0.75 : 0);
      if (s > (best?.s || 0)) best = { s, ncm: row.ncm_code, desc: row.description };
    }
    return best && best.s >= 0.6 ? best : null;
  } catch { return null; }
}
async function esAdmin(req) {
  const auth = req.headers.get("authorization") || ""; if (!auth.startsWith("Bearer ")) return false;
  const key = process.env.SUPABASE_SERVICE_ROLE; if (!key) return false;
  try {
    const payload = (await payloadVerificado(auth.slice(7)));
    const r = await fetch(`${SB_URL}/rest/v1/profiles?select=role&id=eq.${payload.sub}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const p = await r.json(); return Array.isArray(p) && ["admin", "empleado"].includes(p[0]?.role);
  } catch { return false; }
}
// Guarda la corrección del admin en la memoria (pisa lo que hubiera para esa descripción).
async function aprender(description, ncm_code) {
  const key = process.env.SUPABASE_SERVICE_ROLE; if (!key) return { error: "sin service role" };
  const desc = String(description || "").trim(); const ncm = String(ncm_code || "").trim();
  if (!desc || !/^\d{4}\.\d{2}\.\d{2}$/.test(ncm)) return { error: "descripción o NCM inválidos" };
  const desc_norm = desc.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
  const r = await fetch(`${SB_URL}/rest/v1/ncm_cache?on_conflict=desc_norm`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ desc_norm, description: desc, ncm_code: ncm, source: "admin", corrected_by_admin: true }) });
  if (!r.ok) return { error: `ncm_cache ${r.status}: ${(await r.text()).slice(0, 200)}` };
  // La corrección vale para toda la familia (las demás medidas, colores y modelos de lo mismo).
  const fam = familiaDe(desc);
  if (fam) await fetch(`${SB_URL}/rest/v1/ncm_familias?on_conflict=familia`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ familia: fam, ncm_code: ncm, description: desc.slice(0, 300), source: "admin", updated_at: new Date().toISOString() }) }).catch(() => {});
  return { ok: true };
}

export async function POST(req) {
  const frenado = limitar(req, { clave: "ncm", limite: 40 }); if (frenado) return frenado;
  try {
    const { description, image, image_mime, check_ncm_only, check_items, hint, action, ncm_code, lookup } = await req.json();
    if (action === "aprender") {
      if (!(await esAdmin(req))) return Response.json({ error: "unauthorized" }, { status: 401 });
      return Response.json(await aprender(description, ncm_code));
    }
    // Posición escrita a mano (02/11/2026, calculadora del admin): sin IA, devuelve esa misma
    // posición con las alícuotas de la base (o 35/3/21 si no está), la intervención y el antidumping.
    if (lookup) {
      const code = String(lookup).trim();
      if (!/^\d{4}\.\d{2}\.\d{2}$/.test(code)) return Response.json({ error: "NCM inválida" }, { status: 400 });
      return Response.json(await respuestaDeNcm(code, null, {}, "manual", description));
    }
    const hintDigits = String(hint || "").replace(/\D/g, "").slice(0, 8);
    const hintCode = hintDigits.length >= 4 ? hintDigits.replace(/^(\d{4})(\d{0,2})(\d{0,2})$/, (m, a, b, c) => [a, b, c].filter(Boolean).join(".")) : null;
    // Compara la sugerencia del cliente con el resultado final (sobre los dígitos que el cliente cargó, mínimo 6).
    const withHint = (obj) => {
      if (!hintCode) return obj;
      const res = String(obj?.ncm_code || "").replace(/\D/g, "");
      const n = Math.min(Math.max(hintDigits.length, 6), 8);
      const ok = res && res.slice(0, n) === hintDigits.padEnd(n, "0").slice(0, n);
      return { ...obj, hint_code: hintCode, hint_verdict: ok ? "ok" : "diff" };
    };

    // "Revisar intervenciones" de una lista entera: mira la POSICIÓN (reglas fijas) y la DESCRIPCIÓN
    // (reglas de contacto con alimentos + IA) de cada producto, sin reclasificar nada.
    if (Array.isArray(check_items)) {
      const lista = check_items.slice(0, 200).map((x) => ({ id: x?.id ?? null, ncm: String(x?.ncm || "").trim(), description: String(x?.description || "").trim() }));
      const porRegla = lista.map((x) => enforceInterventionByNcm(x.ncm, { required: false, types: [], reason: null }, x.description));
      const paraIA = lista.map((x, i) => ({ ...x, i })).filter((x) => x.description.length >= 3);
      let ia = {}, iaOk = true;
      if (paraIA.length) { try { const r = await intervencionesPorDescripcion(paraIA); for (const [k, v] of Object.entries(r)) ia[paraIA[Number(k)].i] = v; } catch (e) { iaOk = false; console.error("check_items IA:", e?.message); } }
      // También el antidumping de la posición que tiene AHORA cada producto (03/12/2026).
      const items = await Promise.all(lista.map(async (x, i) => ({ id: x.id, ncm: x.ncm, intervention: ia[i]?.required ? enforceInterventionByNcm(x.ncm, ia[i], x.description) : porRegla[i], antidumping: x.ncm ? (await addAntidumping({ ncm_code: x.ncm }, x.description)).antidumping || null : null, internos: x.ncm ? await internosDeNcm(x.ncm) : null })));
      return Response.json({ items, ia: iaOk });
    }

    // Modo "solo chequear intervención de un NCM ya asignado" — no reclasifica, no llama a la IA.
    // Se usa para revisar items que el usuario ya reclasificó manualmente con otro código,
    // así el chequeo de intervención sigue el código ACTUAL en vez de quedar pegado al viejo.
    if (check_ncm_only) {
      const intervention = enforceInterventionByNcm(check_ncm_only, { required: false, types: [], reason: null }, description);
      return Response.json(await addAntidumping({ ncm_code: check_ncm_only, intervention, source: "rules-only" }, description));
    }

    if (!description && !image) return Response.json({ error: "Description or image required" }, { status: 400 });

    // La posición que indica el cliente MANDA (20/10/2026): casi siempre tiene razón y la IA la
    // rechazaba. Si existe en la nomenclatura se usa tal cual; con 6 dígitos (HS del proveedor) y
    // una sola apertura, se completa; con varias aperturas elige la IA entre esas. Solo si el
    // código no existe en la base se clasifica desde cero.
    if (hintCode && hintDigits.length >= 6) {
      const filas = await searchDB(hintCode);
      let codigos = [...new Set(filas.map((f) => f.ncm_code).filter((c) => c.replace(/\D/g, "").startsWith(hintDigits.slice(0, 6))))];
      // Subpartida renumerada (ej. 9405.20 → 9405.21/29 en la nomenclatura vigente): se busca por los 5 primeros dígitos.
      let renumerada = false;
      if (!codigos.length) { codigos = [...new Set(filas.map((f) => f.ncm_code).filter((c) => c.replace(/\D/g, "").startsWith(hintDigits.slice(0, 5))))]; renumerada = codigos.length > 0; }
      if (codigos.length) {
        let elegido = codigos.includes(hintCode) ? hintCode : codigos.length === 1 ? codigos[0] : null;
        if (!elegido && description) { const ap = await elegirAperturaReal(description, hintCode); elegido = ap?.ncm_code && codigos.includes(ap.ncm_code) ? ap.ncm_code : codigos[0]; }
        if (!elegido) elegido = codigos[0];
        const mem = description ? await memoriaAdmin(description) : null;
        const nota = mem && mem.ncm !== elegido ? `Usamos tu posición. Argencargo suele despachar esta mercadería por ${mem.ncm}.` : renumerada ? `Tu ${hintCode} hoy es ${elegido} en la nomenclatura vigente.` : "Usamos la posición que indicaste.";
        const resp = withHint(await respuestaDeNcm(elegido, null, { hint_note: nota }, "cliente", description));
        return Response.json({ ...resp, hint_verdict: "ok" });
      }
    }
    // Familia de la mercadería (misma cosa, otra medida/color/modelo): una sola posición para todas.
    const fam = !image && description && !hintCode ? familiaDe(description) : null;
    // Si NO hay imagen, primero probar overrides por descripción (rápido y barato)
    if (!image && description) {
      // Lo que el admin ya corrigió manda sobre todo lo demás (misma mercadería, otra variante).
      const mem = await memoriaAdmin(description);
      if (mem) return Response.json(withHint(await respuestaDeNcm(mem.ncm, null, {}, "memoria-admin", description)));
      const override = await checkOverride(description);
      if (override) return Response.json(withHint(await addAntidumping({ ...override, intervention: enforceInterventionByNcm(override.ncm_code, override.intervention, description) }, description)));
      // Memoria: si esta descripción ya se clasificó, no se vuelve a llamar a la IA. Con una NCM
      // sugerida por el cliente NO se usa la memoria: hay que evaluar su sugerencia (11/10/2026: con
      // memoria se devolvía lo de antes y la sugerencia nunca se miraba).
      // La familia va ANTES que la memoria por texto exacto: esa memoria tiene guardadas variantes
      // de un mismo producto con posiciones distintas (las clasificó la IA de a una).
      if (fam) {
        const f = await familiaBuscar(fam);
        if (f) {
          if (!f.exacta) await familiaFijar(fam, f.ncm, description);
          return Response.json(withHint(await respuestaDeNcm(f.ncm, null, {}, "familia", description)));
        }
      }
      const recordado = hintCode ? null : await cacheBuscar(description);
      if (typeof recordado === "string" && recordado) {
        const canon = fam ? await familiaFijar(fam, recordado, description) : recordado;
        return Response.json(withHint(await respuestaDeNcm(canon, null, {}, canon === recordado ? "memoria" : "familia", description)));
      }
    }

    // Con foto también mandan los overrides si la descripción los nombra (intercomunicadores, auriculares…).
    if (image && description) {
      const ov = await checkOverride(description);
      if (ov) return Response.json(withHint(await addAntidumping({ ...ov, intervention: enforceInterventionByNcm(ov.ncm_code, ov.intervention, description) }, description)));
    }
    // Clasificar: con imagen → vision, sin imagen → texto
    let claudeResult = image
      ? await classifyWithClaudeVision(image, description, image_mime).catch(e => { console.error("Claude vision error:", e?.status||"", e.message); return null; })
      : await classifyWithClaude(description, hintCode).catch(e => { console.error("Claude error:", e?.status||"", e.message); return null; });
    if (claudeResult?.ncm_code && description) {
      const corregido = await verificarConBase(description, claudeResult.ncm_code, hintCode);
      if (corregido) claudeResult = { ...claudeResult, ...corregido, intervention: corregido.intervention || claudeResult.intervention };
      const apertura = await elegirAperturaReal(description, claudeResult.ncm_code);
      if (apertura?.ncm_code) claudeResult = { ...claudeResult, ...apertura, intervention: apertura.intervention || claudeResult.intervention };
    }

    if (claudeResult?.ncm_code) {
      // Si vino guess_description de visión, lo devolvemos para que el cliente rellene el campo
      const extras = { ...(claudeResult.guess_description ? { guess_description: claudeResult.guess_description } : {}), ...(claudeResult.hint_note ? { hint_note: String(claudeResult.hint_note).slice(0, 200) } : {}) };
      // Forzamos intervención por prefijo de NCM (la IA suele subdetectar ortopedia,
      // suplementos, cosméticos, etc., especialmente cuando el producto se vende
      // como "wellness" sin la palabra "médico").
      // Mientras la IA pensaba, otro renglón de la misma lista pudo haber fijado la familia (o una
      // muy parecida): manda la que ya quedó, así todas las variantes salen con la misma posición.
      if (fam) {
        const ya = await familiaBuscar(fam, { fresco: true });
        const canon = await familiaFijar(fam, ya?.ncm || claudeResult.ncm_code, description);
        if (canon && canon !== claudeResult.ncm_code) {
          cacheGuardar(description, canon, "familia").catch(() => {});
          return Response.json(withHint(await respuestaDeNcm(canon, null, extras, "familia", description)));
        }
      }
      const enforcedIntervention = enforceInterventionByNcm(claudeResult.ncm_code, claudeResult.intervention, description);
      if (!image && description && !hintCode) cacheGuardar(description, claudeResult.ncm_code, "claude").catch(() => {});
      const results = await searchDB(claudeResult.ncm_code);
      if (results.length > 0) return Response.json(withHint(await addAntidumping({ ...pickBest(results, enforcedIntervention), ...extras }, description)));
      // No match en DB pero tenemos NCM de Claude — devolver con defaults
      return Response.json(withHint(await addAntidumping({
        ncm_code: claudeResult.ncm_code,
        ncm_description: null,
        import_duty_rate: 35,
        statistics_rate: 3,
        iva_rate: 21,
        intervention: enforcedIntervention,
        source: image ? "claude-vision" : "claude",
        ...extras,
      }, description)));
    }

    return Response.json({ error: "No se pudo clasificar la mercadería", fallback: true }, { status: 200 });
  } catch (e) {
    console.error("NCM route error:", e.message);
    return Response.json({ error: e.message, fallback: true }, { status: 200 });
  }
}
