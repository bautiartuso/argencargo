// De una cotización aceptada a una operación (15/12/2026, pedido de Bautista).
//
// Cuando el cliente toca «Avanzar» con Marítimo Carga LCL/FCL (en el link del presupuesto o en la
// calculadora del portal) la operación nace sola: primera etapa (PROVEEDOR, 1 de 8), con los productos,
// los bultos y el presupuesto de la cotización. Recién ahí aparece en CRM → Etiquetado LCL.
// Solo servidor: escribe con la clave de servicio.
//
// - Una cotización da UNA operación: quotes.operation_id la deja atada y la segunda vez devuelve la misma.
// - Si la cotización no tiene ficha de cliente (un contacto del CRM que todavía no importó), se busca
//   por teléfono y, si no hay, se crea la ficha mínima (nombre + WhatsApp), igual que en Gestión
//   Integral: la operación se crea igual, necesita un cliente y la etiqueta lleva su código. Después el
//   cliente crea su cuenta desde el mismo link del presupuesto (/api/presupuesto/[token]/cuenta) y queda
//   atada a esa ficha.
// - Si la cotización no trae ni nombre ni contacto (las que se mandan sueltas a un interesado), el link le
//   pide nombre y WhatsApp antes de avanzar (datosQueFaltan) y con eso nace la ficha.
// - El presupuesto queda en automático con los números que el cliente aceptó: al abrir la operación el
//   recálculo solo puede subirlo, nunca bajarlo.
import { codigosPosibles } from "./gi-prospecto";

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
export const CANAL_LCL = "maritimo_a_china";

const num = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return isFinite(n) && n > 0 ? n : 0; };
const svc = async (path, init = {}) => {
  const k = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1${path}`, { ...init, cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const t = await r.text(); let data = null; try { data = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data, texto: t };
};
const filas = (r) => (r.ok && Array.isArray(r.data) ? r.data : []);
const REP = { Prefer: "return=representation" };

// ── Productos y bultos de una operación → lo que arranca cargado en el editor de etiquetas ──
// Cada producto con sus cajas. Vale la asignación explícita (operation_items.package_ids); si no hay,
// un solo producto se lleva todos los bultos, y con la misma cantidad de productos que de bultos van uno
// a uno por orden. Lo que no se puede asignar queda aparte, sin nombre, para que lo acomode una persona.
export function prefillEtiquetas(items = [], paqs = []) {
  const usados = new Set();
  const de = items.map((it) => {
    const ids = (Array.isArray(it.package_ids) ? it.package_ids : []).map(String);
    const suyos = paqs.filter((p) => ids.includes(String(p.id)) && !usados.has(p.id));
    suyos.forEach((p) => usados.add(p.id));
    return suyos;
  });
  const libres = paqs.filter((p) => !usados.has(p.id));
  const sin = items.map((_, i) => i).filter((i) => !de[i].length);
  if (sin.length === 1) de[sin[0]] = libres.splice(0);
  else if (sin.length > 1 && sin.length === libres.length) sin.forEach((i) => { de[i] = [libres.shift()]; });
  const cajas = (bultos, unidades) => {
    const total = bultos.reduce((s, p) => s + (Math.round(num(p.quantity)) || 1), 0);
    const porCaja = total > 0 && unidades > 0 && Number.isInteger(unidades / total) ? unidades / total : 0;
    return bultos.map((p) => ({ n: Math.round(num(p.quantity)) || 1, qty: porCaja, largo: num(p.length_cm), ancho: num(p.width_cm), alto: num(p.height_cm), peso: num(p.gross_weight_kg) }));
  };
  // Con todos los bultos ya repartidos, el producto que quedó sin ninguno viaja dentro de la caja de
  // otro (una grifería adentro de su bacha): no lleva etiqueta propia y no se lista.
  const todoRepartido = paqs.length > 0 && !libres.length;
  const productos = items.map((it, i) => ({ sku: "", descripcion: String(it.description || "").trim(), cajas: cajas(de[i], num(it.quantity)) })).filter((p) => !todoRepartido || p.cajas.length);
  if (libres.length) productos.push({ sku: "", descripcion: "", cajas: cajas(libres, 0) });
  return productos;
}

// ── Cliente de la cotización ──
// Un nombre sirve si trae letras: de ahí sale el código del cliente, que es lo que va arriba en la etiqueta.
const nombreUtil = (...xs) => xs.map((x) => String(x || "").replace(/\s+/g, " ").trim().slice(0, 80)).find((x) => /[A-Za-zÀ-ÿ]{2}/.test(x)) || "";
const contactoDe = async (quote) => (quote.crm_contact_id ? filas(await svc(`/crm_contacts?id=eq.${quote.crm_contact_id}&select=id,name,wa_name,phone,client_id`))[0] || null : null);

// Qué hay que pedirle a la persona antes de abrir la operación: { nombre, whatsapp } o null si no falta nada.
// La mayoría de las cotizaciones que se mandan a interesados no tienen ficha ni contacto: sin un nombre no
// hay código de cliente, y sin cliente no hay operación.
export async function datosQueFaltan(quote) {
  if (!quote || quote.client_id || quote.operation_id) return null;
  const c = await contactoDe(quote);
  if (c?.client_id) return null;
  const falta = { nombre: !nombreUtil(quote.client_name, c?.name, c?.wa_name), whatsapp: !c };
  return falta.nombre || falta.whatsapp ? falta : null;
}

// `datos` = { nombre, whatsapp } que escribió la persona en el link (solo se usan si la cotización no los trae).
async function clienteDe(quote, datos = {}) {
  const SEL = "id,client_code,first_name,last_name";
  if (quote.client_id) return filas(await svc(`/clients?id=eq.${quote.client_id}&select=${SEL}`))[0] || null;
  const c = await contactoDe(quote);
  const atar = (cl) => (c ? svc(`/crm_contacts?id=eq.${c.id}&client_id=is.null`, { method: "PATCH", body: JSON.stringify({ client_id: cl.id }) }).catch(() => null) : null);
  if (c?.client_id) return filas(await svc(`/clients?id=eq.${c.client_id}&select=${SEL}`))[0] || null;
  // El teléfono del contacto del CRM es de fiar (es el WhatsApp con el que nos escribió): con ese se busca la
  // ficha. El que escribe la persona en el link NO se usa para buscar: cualquiera podría poner el número de
  // otro cliente y después crearle la cuenta; con datos escritos siempre nace una ficha nueva.
  let tel = String(c?.phone || "").replace(/\D/g, "");
  if (tel.length >= 8) {
    const ya = filas(await svc(`/clients?whatsapp_digitos=like.*${tel.slice(-10)}&select=${SEL}&limit=1`))[0];
    if (ya) { await atar(ya); return ya; }
  }
  // El del CRM viene completo, con código de país: va con «+». El que escribe la persona va como lo escribió
  // («11 2345-6789»): la base lo pasa sola al formato argentino, y con un «+» adelante lo tomaría por extranjero.
  let mas = !!c;
  if (!c) { tel = String(datos.whatsapp || "").replace(/\D/g, "").slice(0, 15); mas = /^\s*\+/.test(String(datos.whatsapp || "")); }
  // Ficha mínima: nombre + WhatsApp. El resto lo completa la persona cuando crea su cuenta o el equipo.
  const partes = nombreUtil(quote.client_name, c?.name, c?.wa_name, datos.nombre).split(" ").filter(Boolean);
  const first = partes[0] || "", last = partes.slice(1).join(" ") || "—";
  if (!first) return null;
  const base = { first_name: first, last_name: last, whatsapp: tel.length >= 8 ? `${mas ? "+" : ""}${tel}` : "—", email: "—", street: "—", postal_code: "—", city: "—", province: "—" };
  for (const code of codigosPosibles(first, last)) {
    const r = await svc(`/clients?select=${SEL}`, { method: "POST", headers: REP, body: JSON.stringify({ ...base, client_code: code }) });
    const cl = filas(r)[0];
    if (cl?.id) { await atar(cl); return { ...cl, nuevo: true }; }
    // La base admite hasta dos fichas por teléfono: si ese número ya está en dos, la ficha nace sin teléfono.
    if (/PHONE_LIMIT/i.test(r.texto) && base.whatsapp !== "—") {
      base.whatsapp = "—";
      const r2 = await svc(`/clients?select=${SEL}`, { method: "POST", headers: REP, body: JSON.stringify({ ...base, client_code: code }) });
      const cl2 = filas(r2)[0];
      if (cl2?.id) { await atar(cl2); return { ...cl2, nuevo: true }; }
      if (!/duplicate/i.test(r2.texto)) { console.error("[op-desde-cotizacion] alta de cliente", r2.status, r2.texto.slice(0, 200)); break; }
      continue;
    }
    if (!/duplicate/i.test(r.texto)) { console.error("[op-desde-cotizacion] alta de cliente", r.status, r.texto.slice(0, 200)); break; }
  }
  return null;
}

// ── Cotización → operación ──
// Devuelve { op: { id, operation_code }, cliente (con nuevo: true si la ficha se creó acá), creada, incompleta }
// o { falta: "cliente" | "operacion" }.
export async function crearOpDesdeCotizacion(quote, elegida, datos = {}) {
  const SEL_OP = "id,operation_code,client_id";
  if (quote.operation_id) {
    const op = filas(await svc(`/operations?id=eq.${quote.operation_id}&select=${SEL_OP}`))[0];
    if (op) return { op, creada: false, cliente: filas(await svc(`/clients?id=eq.${op.client_id}&select=id,client_code,first_name,last_name`))[0] || null };
  }
  const cliente = await clienteDe(quote, datos);
  if (!cliente) return { falta: "cliente" };

  // Traba contra el doble toque: la toma quien logra marcar la cotización como «convertida» (y sin
  // operación todavía). Si otro pedido ya la está armando, este no crea nada.
  const traba = await svc(`/quotes?id=eq.${quote.id}&operation_id=is.null&status=neq.converted`, { method: "PATCH", headers: REP, body: JSON.stringify({ status: "converted" }) });
  if (!filas(traba).length) {
    const q = filas(await svc(`/quotes?id=eq.${quote.id}&select=operation_id`))[0];
    const op = q?.operation_id ? filas(await svc(`/operations?id=eq.${q.operation_id}&select=${SEL_OP}`))[0] : null;
    return op ? { op, creada: false, cliente } : { falta: "operacion" };
  }
  const soltar = () => svc(`/quotes?id=eq.${quote.id}&operation_id=is.null`, { method: "PATCH", body: JSON.stringify({ status: "accepted" }) }).catch(() => null);

  const productos = Array.isArray(quote.products) ? quote.products.filter((p) => String(p?.description || "").trim()) : [];
  const bultos = Array.isArray(quote.packages) ? quote.packages.filter((b) => num(b?.length) || num(b?.width) || num(b?.height) || num(b?.weight)) : [];
  const e = elegida || {};
  const cuerpo = {
    client_id: cliente.id, channel: "maritimo_blanco", origin: quote.origin || "China", service_type: "courier", status: "pendiente",
    description: productos.length === 1 ? String(productos[0].description).trim().slice(0, 200) : productos.length ? "Consolidado" : null,
    has_battery: !!quote.has_battery, shipping_to_door: !!quote.delivery && !["oficina", "coordinar"].includes(quote.delivery),
    budget_mode: "auto", budget_total: num(e.totalAbonar), budget_flete: num(e.flete), budget_seguro: num(e.seguro), budget_taxes: num(e.totalTax),
  };
  let op = null;
  for (let i = 0; i < 3 && !op; i++) {
    const cod = await svc(`/rpc/next_operation_code`, { method: "POST", body: "{}" });
    if (typeof cod.data !== "string") { console.error("[op-desde-cotizacion] código", cod.status, cod.texto.slice(0, 200)); break; }
    const r = await svc(`/operations?select=${SEL_OP}`, { method: "POST", headers: REP, body: JSON.stringify({ ...cuerpo, operation_code: cod.data }) });
    op = filas(r)[0] || null;
    // Otro alta se llevó el mismo código en el medio: se pide el siguiente.
    if (!op && !/duplicate/i.test(r.texto)) { console.error("[op-desde-cotizacion] operación", r.status, r.texto.slice(0, 300)); break; }
  }
  if (!op) { await soltar(); return { falta: "operacion" }; }

  // Bultos primero: los productos apuntan a ellos (package_ids) con el id que les da la base.
  let incompleta = false;
  const idBulto = new Map();
  if (bultos.length) {
    const r = await svc(`/operation_packages?select=id,package_number`, { method: "POST", headers: REP, body: JSON.stringify(bultos.map((b, i) => ({
      operation_id: op.id, package_number: i + 1, quantity: Math.round(num(b.qty)) || 1,
      length_cm: num(b.length) || null, width_cm: num(b.width) || null, height_cm: num(b.height) || null, gross_weight_kg: num(b.weight) || null,
    }))) });
    if (!r.ok) { incompleta = true; console.error("[op-desde-cotizacion] bultos", r.status, r.texto.slice(0, 300)); }
    filas(r).forEach((p) => { const b = bultos[p.package_number - 1]; if (b) { idBulto.set(`i${p.package_number - 1}`, p.id); if (b.id != null) idBulto.set(`k${b.id}`, p.id); } });
  }
  if (productos.length) {
    const r = await svc(`/operation_items`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(productos.map((p, i) => {
      const ncm = p.ncm && typeof p.ncm === "object" ? p.ncm : null;
      const codigo = ncm?.ncm_code && String(ncm.ncm_code).toUpperCase() !== "MANUAL" ? String(ncm.ncm_code) : null;
      // La asignación viene del producto (cotizaciones del admin) o del bulto (calculadora del portal).
      const suyos = [
        ...(Array.isArray(p.package_ids) ? p.package_ids.map((k) => idBulto.get(`k${k}`)) : []),
        ...bultos.map((b, j) => (Array.isArray(b.product_ids) && b.product_ids.map(String).includes(String(i)) ? idBulto.get(`i${j}`) : null)),
      ].filter(Boolean);
      const tasa = (v) => (v == null || v === "" || !isFinite(Number(v)) ? null : Number(v));
      return {
        operation_id: op.id, description: String(p.description).trim().slice(0, 300), quantity: Math.round(num(p.quantity)) || 1, unit_price_usd: num(p.unit_price),
        ncm_code: codigo, import_duty_rate: ncm ? tasa(ncm.import_duty_rate) : null, statistics_rate: ncm ? tasa(ncm.statistics_rate) : null, iva_rate: ncm ? tasa(ncm.iva_rate) : null,
        intervention: ncm?.intervention && typeof ncm.intervention === "object" ? ncm.intervention : null,
        package_ids: suyos.length ? [...new Set(suyos)] : null,
      };
    })) });
    if (!r.ok) { incompleta = true; console.error("[op-desde-cotizacion] productos", r.status, r.texto.slice(0, 300)); }
  }

  const atada = await svc(`/quotes?id=eq.${quote.id}`, { method: "PATCH", body: JSON.stringify({ operation_id: op.id, ...(quote.client_id ? {} : { client_id: cliente.id, client_code: cliente.client_code }),
    ...(String(quote.client_name || "").trim() ? {} : { client_name: `${cliente.first_name || ""} ${cliente.last_name && cliente.last_name !== "—" ? cliente.last_name : ""}`.trim() || null }) }) });
  if (!atada.ok) console.error("[op-desde-cotizacion] no se pudo atar la cotización", atada.status, atada.texto.slice(0, 200));
  return { op, cliente, creada: true, incompleta };
}

// Operación y cuenta del portal de una cotización: { operacion, cuenta: "falta" | "tiene" | null, cliente }.
// «falta» = la operación ya existe y la ficha del cliente todavía no tiene cuenta para entrar al portal.
export async function cuentaDeCotizacion(quote) {
  if (!quote?.operation_id) return { operacion: null, cuenta: null, cliente: null };
  const op = filas(await svc(`/operations?id=eq.${quote.operation_id}&select=operation_code,client_id`))[0];
  const cliente = op?.client_id ? filas(await svc(`/clients?id=eq.${op.client_id}&select=id,client_code,first_name,last_name,email,auth_user_id`))[0] || null : null;
  return { operacion: op?.operation_code || null, cuenta: cliente ? (cliente.auth_user_id ? "tiene" : "falta") : null, cliente };
}

// Aviso al admin (campanita + push). `url` es a dónde lleva.
export async function avisarAdmins({ title, body, url = "/admin" }) {
  const base = process.env.PUBLIC_BASE_URL || "https://www.argencargo.com.ar";
  const admins = filas(await svc(`/profiles?role=eq.admin&select=id`));
  for (const a of admins) {
    await svc(`/notifications`, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ user_id: a.id, portal: "admin", title, body, link: url }) }).catch(() => null);
    fetch(`${base}/api/push/send`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.CRON_SECRET}` }, body: JSON.stringify({ user_id: a.id, portal: "admin", title, body, url }) }).catch(() => {});
  }
}
