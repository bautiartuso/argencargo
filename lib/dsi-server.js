// Lectura de la DSI del lado del servidor (27/10/2026): las DSI cargadas antes de que el lector sacara
// la cabecera (remitente, liquidación, domicilio) se vuelven a leer del PDF del legajo una sola vez y
// se guarda el resultado en legajo_docs.datos de todas las copias (cada op del vuelo tiene la suya).
import { parseDsiTokens } from "./dsi.js";
import { calcOpBudget } from "./calc";

export async function tokensDePdf(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.js");
  const lib = pdfjs.default || pdfjs;
  const pdf = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const toks = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 15); i++) {
    const tc = await (await pdf.getPage(i)).getTextContent();
    toks.push(...tc.items.map((x) => String(x.str || "").trim()).filter(Boolean));
  }
  return toks;
}

export async function leerDsiPdf(bytes) {
  return parseDsiTokens(await tokensDePdf(bytes));
}

// DSI que llega sola por mail (09/12/2026, UPS): lo mismo que hace el admin al subirla desde el vuelo
// (aplicarDsiAOp en app/admin/page.js), del lado del servidor. Solo aéreo A de un responsable inscripto:
// la DSI entra al despacho (budget_tax_detail.dsi) y se recalculan SOLO los impuestos. Si se cambia una, cambiar la otra.
const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const rest = async (path, init = {}) => {
  const key = process.env.SUPABASE_SERVICE_ROLE;
  const r = await fetch(`${SB_URL}/rest/v1${path}`, { ...init, cache: "no-store", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  if (!r.ok) return null;
  if (init.method) return true;
  const j = await r.json().catch(() => null);
  return Array.isArray(j) ? j : null;
};
// simular: devuelve lo que guardaría, sin guardar (para probar).
export async function aplicarDsiServidor(opId, dsi, { simular = false } = {}) {
  if (!dsi?.lines?.length) return false;
  const op = (await rest(`/operations?id=eq.${opId}&select=*,clients(tax_condition)&limit=1`))?.[0];
  if (!op || op.channel !== "aereo_blanco" || op.clients?.tax_condition !== "responsable_inscripto") return false;
  const td = op.budget_tax_detail && typeof op.budget_tax_detail === "object" ? op.budget_tax_detail : {};
  const { clients: _c, ...opBase } = op;
  // Desaduanaje leído de la factura del courier, si todavía no hay uno cargado a mano.
  let desFactura = null;
  if (!(Number(op.despacho_desaduanaje_usd) > 0)) {
    const fc = await rest(`/legajo_docs?operation_id=eq.${opId}&tipo=eq.factura_courier&borrado_at=is.null&select=datos&order=uploaded_at.desc&limit=1`);
    const d = fc?.[0]?.datos?.desaduanaje;
    if (d?.usdConIva > 0) desFactura = d.usdConIva;
  }
  const opNuevo = { ...opBase, ...(desFactura ? { despacho_desaduanaje_usd: desFactura } : {}), budget_tax_detail: { ...td, dsi: { ...dsi, cargado_at: new Date().toISOString() } } };
  const [items, pkgs, tariffs, ov, cfg, decl] = await Promise.all([
    rest(`/operation_items?operation_id=eq.${opId}&select=*`),
    rest(`/operation_packages?operation_id=eq.${opId}&select=*`),
    rest(`/tariffs?select=*`),
    op.client_id ? rest(`/client_tariff_overrides?client_id=eq.${op.client_id}&select=*`) : [],
    rest(`/calc_config?select=key,value`),
    rest(`/flight_invoice_items?operation_id=eq.${opId}&select=quantity,unit_price_declared_usd`),
  ]);
  // Si falla alguna lectura no se guarda nada: impuestos calculados sin tarifas darían cualquier cosa.
  if (!items?.length || !pkgs || !tariffs?.length || !ov || !cfg?.length || !decl) return false;
  const config = {}; cfg.forEach((r) => { config[r.key] = Number(r.value); });
  const { totalTax, taxDetail, taxesBilledByArgencargo } = calcOpBudget(opNuevo, items, pkgs, tariffs, config, ov, { tax_condition: "responsable_inscripto" }, decl);
  const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
  const body = { budget_taxes: r2(totalTax), budget_tax_detail: taxDetail || null, ...(desFactura ? { despacho_desaduanaje_usd: desFactura } : {}), ...(taxesBilledByArgencargo ? { budget_total: r2(Number(op.budget_total || 0) - Number(op.budget_taxes || 0) + totalTax) } : {}) };
  if (simular) return body;
  return (await rest(`/operations?id=eq.${opId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(body) })) === true;
}
