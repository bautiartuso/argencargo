// Quién puede ser el cliente de un chat que no está vinculado, y qué importó antes (17/12/2026).
// Caso que lo disparó: el chat era de una persona y la cuenta estaba a nombre de otra con el mismo
// apellido; la extensión decía "Todavía no es cliente" y "Generar cotización" no sabía que esa cuenta
// ya había importado. Acá se buscan los clientes que comparten apellido o empresa con el nombre del
// chat y se leen las últimas importaciones (productos y bultos reales) para que la cotización pueda
// armarse desde ahí. Solo lectura. Lo usan /api/crm/cotizar y /api/crm/candidatos.
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const sbh = () => { const k = process.env.SUPABASE_SERVICE_ROLE; return { apikey: k, Authorization: `Bearer ${k}` }; };
const leer = (p) => fetch(`${SB_URL}/rest/v1${p}`, { headers: sbh(), cache: "no-store" }).then((r) => r.json()).then((r) => (Array.isArray(r) ? r : [])).catch(() => []);

const plano = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Palabras que no identifican a nadie (rubros, tratamientos, formas de sociedad).
const VACIAS = new Set(["importaciones", "importadora", "import", "imports", "argentina", "china", "ventas", "oficial", "store", "tienda", "shop", "empresa", "grupo", "group", "srl", "sas", "s.a", "soluciones", "servicios", "comercial", "distribuidora", "mayorista", "cliente", "nuevo", "nueva", "whatsapp", "business", "celular", "trabajo", "personal", "señor", "senor", "doctor"]);
export const palabrasDe = (...nombres) => [...new Set(nombres.flatMap((n) => plano(n).split(/[^a-zñ]+/)).filter((p) => p.length >= 4 && !VACIAS.has(p)))].slice(0, 5);
const tokens = (s) => plano(s).split(/[^a-zñ]+/).filter(Boolean);
// La base no ignora tildes: se busca con las vocales como comodín y después se compara exacto acá.
const comodin = (p) => p.replace(/[aeiou]/g, "_");
export const nombreDe = (c) => [c.first_name, c.last_name].filter(Boolean).join(" ").trim() || c.company_name || "";
const SEL = "id,client_code,first_name,last_name,company_name,tax_condition,vendedor_id";
const EN_CURSO = new Set(["pendiente", "en_deposito_origen", "en_preparacion", "en_transito", "arribo_argentina", "en_aduana", "entregada"]);

const fila = (c, x) => ({
  id: c.id, code: c.client_code || "", nombre: nombreDe(c), first_name: c.first_name || "", last_name: c.last_name || "", company_name: c.company_name || "",
  regimen: c.tax_condition === "responsable_inscripto" ? "responsable_inscripto" : "monotributo",
  motivo: x.motivo, importaciones: x.importaciones || 0, en_curso: !!x.enCurso, ultima_codigo: x.ultima?.operation_code || "", ultima_fecha: x.ultima?.created_at || null,
});

// Clientes que pueden ser la persona de un chat. soloVendedor: id del vendedor que consulta (ve solo los suyos).
export async function candidatosCliente({ nombres = [], excluir = null, soloVendedor = null, max = 4 }) {
  const pal = palabrasDe(...nombres);
  if (!pal.length) return [];
  const o = pal.flatMap((p) => [`last_name.ilike.*${comodin(p)}*`, ...(p.length >= 5 ? [`company_name.ilike.*${comodin(p)}*`] : [])]).join(",");
  const filas = await leer(`/clients?select=${SEL}&or=(${o})${soloVendedor ? `&vendedor_id=eq.${soloVendedor}` : ""}&limit=60`);
  const cands = [];
  for (const c of filas) {
    if (excluir && c.id === excluir) continue;
    const ap = tokens(c.last_name), no = tokens(c.first_name), em = tokens(c.company_name);
    const porApellido = pal.filter((p) => ap.includes(p)), porEmpresa = pal.filter((p) => p.length >= 5 && em.includes(p));
    if (!porApellido.length && !porEmpresa.length) continue;
    const mismoNombre = pal.some((p) => no.includes(p) && !porApellido.includes(p));
    cands.push({ c, puntos: (porApellido.length ? 3 : 0) + (porEmpresa.length ? 1 : 0) + (mismoNombre ? 2 : 0), motivo: mismoNombre && porApellido.length ? "mismo nombre y apellido" : porApellido.length ? "mismo apellido" : "misma empresa" });
  }
  if (!cands.length) return [];
  const ids = cands.map((x) => x.c.id);
  const ops = await leer(`/operations?client_id=in.(${ids.join(",")})&status=neq.cancelada&select=client_id,operation_code,status,created_at&order=created_at.desc&limit=600`);
  for (const x of cands) {
    const suyas = ops.filter((p) => p.client_id === x.c.id);
    x.importaciones = suyas.length; x.ultima = suyas[0] || null; x.enCurso = suyas.some((p) => EN_CURSO.has(p.status));
    x.puntos += (suyas.length ? 2 : 0) + (x.enCurso ? 1 : 0);
  }
  cands.sort((a, b) => b.puntos - a.puntos || String(b.ultima?.created_at || "").localeCompare(String(a.ultima?.created_at || "")));
  return cands.slice(0, max).map((x) => fila(x.c, x));
}

// Cuentas dueñas de las operaciones que se nombran en un texto ("AC-0123"): si en el chat se habló de
// una operación, la cuenta de esa operación es casi seguro la de esta persona.
export async function cuentasPorOperacion(texto, { excluir = [], soloVendedor = null } = {}) {
  const cods = [...new Set((String(texto || "").toUpperCase().match(/\bAC-\d{3,5}\b/g) || []))].slice(0, 12);
  if (!cods.length) return [];
  const ops = await leer(`/operations?operation_code=in.(${cods.join(",")})&status=neq.cancelada&select=client_id,operation_code`);
  const ids = [...new Set(ops.map((o) => o.client_id).filter((id) => id && !excluir.includes(id)))];
  if (!ids.length) return [];
  const cl = await leer(`/clients?id=in.(${ids.join(",")})&select=${SEL}${soloVendedor ? `&vendedor_id=eq.${soloVendedor}` : ""}`);
  const todas = await leer(`/operations?client_id=in.(${cl.map((c) => c.id).join(",") || "00000000-0000-0000-0000-000000000000"})&status=neq.cancelada&select=client_id,operation_code,status,created_at&order=created_at.desc&limit=400`);
  return cl.map((c) => { const suyas = todas.filter((o) => o.client_id === c.id); return fila(c, { motivo: `en el chat se nombra ${ops.find((o) => o.client_id === c.id)?.operation_code}`, importaciones: suyas.length, enCurso: suyas.some((o) => EN_CURSO.has(o.status)), ultima: suyas[0] || null }); });
}

// Últimas importaciones de uno o varios clientes, con sus productos y bultos reales.
export async function importacionesDe(clientIds, porCliente = 4) {
  const ids = [...new Set((clientIds || []).filter(Boolean))];
  if (!ids.length) return [];
  const todas = await leer(`/operations?client_id=in.(${ids.join(",")})&status=neq.cancelada&select=id,client_id,operation_code,channel,status,origin,created_at,has_battery,cbm,gross_weight_kg&order=created_at.desc&limit=400`);
  const cuenta = {}; const ops = todas.filter((o) => (cuenta[o.client_id] = (cuenta[o.client_id] || 0) + 1) <= porCliente);
  if (!ops.length) return [];
  const en = `in.(${ops.map((o) => o.id).join(",")})`;
  const [items, pkgs] = await Promise.all([
    leer(`/operation_items?operation_id=${en}&select=operation_id,description,quantity,unit_price_usd,ncm_code,import_duty_rate,statistics_rate,iva_rate,intervention,antidumping_note&order=created_at.asc&limit=1000`),
    leer(`/operation_packages?operation_id=${en}&select=operation_id,package_number,quantity,length_cm,width_cm,height_cm,gross_weight_kg&order=package_number.asc&limit=1000`),
  ]);
  return ops.map((o) => ({ ...o, items: items.filter((i) => i.operation_id === o.id), pkgs: pkgs.filter((p) => p.operation_id === o.id) })).filter((o) => o.items.length || o.pkgs.length);
}

export const viaDe = (ch) => (/^maritimo/.test(String(ch || "")) ? "marítimo" : /^aereo/.test(String(ch || "")) ? "aéreo" : "");
const n2 = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? n : null; };
const coma = (v) => String(Math.round(Number(v) * 100) / 100).replace(".", ",");
const fecha = (iso) => { const s = String(iso || ""); return s.length >= 10 ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : ""; };
const ESTADO = { pendiente: "pendiente", en_deposito_origen: "en el depósito de origen", en_preparacion: "en preparación", en_transito: "en tránsito", arribo_argentina: "arribó a Argentina", en_aduana: "en aduana", entregada: "lista para retirar", operacion_cerrada: "entregada" };

// Texto que lee Claude: una importación por bloque, con lo que trajo de verdad.
export function textoImportaciones(ops, rotulo = () => "") {
  return ops.map((o) => {
    const prods = o.items.slice(0, 25).map((i) => `${i.quantity || 1} × ${String(i.description || "").slice(0, 90)}${n2(i.unit_price_usd) ? ` (USD ${coma(i.unit_price_usd)} c/u)` : ""}`).join("; ");
    const cajas = o.pkgs.slice(0, 25).map((p) => `${p.quantity || 1} × ${n2(p.length_cm) && n2(p.width_cm) && n2(p.height_cm) ? `${coma(p.length_cm)}×${coma(p.width_cm)}×${coma(p.height_cm)} cm` : "sin medidas"}${n2(p.gross_weight_kg) ? `, ${coma(p.gross_weight_kg)} kg c/u` : ""}`).join("; ");
    return `${o.operation_code}${rotulo(o)} · ${viaDe(o.channel) || "sin vía"} · origen ${o.origin || "China"} · creada el ${fecha(o.created_at)} · ${ESTADO[o.status] || o.status}\n  productos: ${prods || "sin cargar"}\n  bultos: ${cajas || (n2(o.cbm) ? `volumen total ${coma(o.cbm)} m³${n2(o.gross_weight_kg) ? `, ${coma(o.gross_weight_kg)} kg` : ""}` : "sin cargar")}`;
  }).join("\n");
}

// Los productos y bultos de una importación, multiplicados (lo arma el sistema, no el modelo).
export function escalarImportacion(o, factor) {
  const f = n2(factor) || 1;
  const productos = o.items.map((i) => ({ descripcion: String(i.description || "").trim().slice(0, 120), precio_usd: n2(i.unit_price_usd), cantidad: Math.max(1, Math.round((Number(i.quantity) || 1) * f)) })).filter((p) => p.descripcion);
  let bultos = o.pkgs.map((p) => { const medidas = n2(p.length_cm) && n2(p.width_cm) && n2(p.height_cm); return { cantidad: Math.max(1, Math.ceil((Number(p.quantity) || 1) * f - 1e-6)), largo_cm: medidas ? n2(p.length_cm) : null, ancho_cm: medidas ? n2(p.width_cm) : null, alto_cm: medidas ? n2(p.height_cm) : null, peso_kg: n2(p.gross_weight_kg), volumen_m3: null }; }).filter((b) => b.largo_cm || b.peso_kg);
  if (!bultos.some((b) => b.largo_cm) && n2(o.cbm)) bultos = [{ cantidad: 1, largo_cm: null, ancho_cm: null, alto_cm: null, peso_kg: n2(o.gross_weight_kg) ? Math.round(n2(o.gross_weight_kg) * f * 100) / 100 : null, volumen_m3: Math.round(n2(o.cbm) * f * 1000) / 1000 }];
  // Posición arancelaria que se usó en esa importación (ya revisada a mano). Va solo el código: las
  // alícuotas las vuelve a buscar la calculadora, así salen las de hoy.
  const ncm = {};
  for (const i of o.items) { const d = String(i.description || "").trim().slice(0, 120); if (d && /^\d{4}\.\d{2}\.\d{2}$/.test(String(i.ncm_code || ""))) ncm[d] = i.ncm_code; }
  return { productos, bultos, ncm };
}
