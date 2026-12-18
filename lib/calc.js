// Cálculo de presupuesto de una operación.
// Pura y sin dependencias externas — fácil de testear.
//
// Inputs:
//   op:              { channel, origin, has_battery, shipping_to_door, shipping_cost, ... }
//   items:           [{ unit_price_usd, quantity, import_duty_rate, statistics_rate, iva_rate, internos_rate, iva_additional_rate, iigg_rate, iibb_rate, ncm_code }]
//   pkgs:            [{ quantity, gross_weight_kg, length_cm, width_cm, height_cm }]
//   tariffs:         [{ service_key, min_qty, max_qty, rate, id }]
//   config:          { cert_flete_aereo_real, cert_flete_aereo_ficticio, cert_flete_maritimo_ficticio, antidumping_calzado_usd_par }
//   clientOverrides: [{ tariff_id, custom_rate }]
//   client:          { tax_condition }  // "responsable_inscripto" para RI
//
// Output: { totalTax, flete, seguro, totalAbonar, shipCost }

// Antidumping calzado (NCM cap. 64): la Aduana toma un valor imponible MÍNIMO por par para
// calcular DIE/tasa estadística/IVA, sin importar lo que realmente pagó el cliente al proveedor
// (ej. par comprado a USD 9 tributa como si fuera USD 15,75). Piso configurable en calc_config
// (antidumping_calzado_usd_par). Solo toca el valor usado para
// la BASE IMPONIBLE — el FOB real (lo efectivamente pagado) no se toca en ningún lado.
// La medida venció el 14/12/2026 y no se prorrogó: el piso quedó en 0 = apagado. Sin valor cargado
// tampoco se aplica (antes caía en 15,75). Si vuelve una medida, se carga el piso en Tarifas.
// Acepta tanto items con unit_price_usd (lib/calc, admin) como unit_price (calculadoras de UI),
// y tanto ncm_code plano como ncm.ncm_code (estado de producto antes de persistir).
// Impuestos que solo aplican a maritimo y son fijos: 20% IVA adicional, 6% Ganancias, 5% IIBB.
// Viven aca porque estaban copiados en cuatro lugares (calc, admin x2, gi) y alcanzaba con que
// alguien tocara uno para que el presupuesto de una pantalla no coincidiera con el de otra.
// Un item los puede pisar cargando el valor; vacio significa "usar estos".
import { asignarDsi } from "./dsi.js";
import { tasaInternos, INTERNOS_QUE_ES } from "./internos.js";

export const TASA_IVA_ADICIONAL = 0.20;
export const TASA_IIGG = 0.06;
export const TASA_IIBB = 0.05;
export const tasaODefault = (v, def) => (v == null || v === "") ? def : Number(v) / 100;

// Impuestos internos: la cuenta y la explicación viven en lib/internos.js (las usa también lib/dsi.js).
export { tasaInternos, INTERNOS_QUE_ES };

export function applyAntidumpingFloor(items, config) {
  const floor = Number(config?.antidumping_calzado_usd_par) || 0;
  if (!(floor > 0)) return items;
  let changed = false;
  const out = items.map(it => {
    const ncm = String(it.ncm_code || it.ncm?.ncm_code || "").replace(/[^0-9]/g, "");
    // Solo calzado terminado (6401 a 6405). Las partes (6406: plantillas, taloneras) no llevan la
    // medida; antes se tomaba el capítulo entero y unas plantillas de USD 0,70 tributaban sobre 15,75.
    if (!/^640[1-5]/.test(ncm)) return it;
    const qty = Number(it.quantity || 1);
    const hasUsd = "unit_price_usd" in it;
    const real = Number(hasUsd ? it.unit_price_usd : it.unit_price ?? 0) * qty;
    if (real >= floor * qty) return it;
    changed = true;
    return hasUsd ? { ...it, unit_price_usd: floor } : { ...it, unit_price: floor };
  });
  return changed ? out : items;
}

// Aumento del aéreo por temporada alta + combustible (vigente desde el viernes 25/09/2026).
// Las ops creadas antes siguen con lo anterior: mínimo 5 kg desde China y baterías USD 2/kg RI.
// Desde el corte: mínimo 10 kg, baterías USD 1/kg para todos, y el tramo +100 kg distingue la
// condición fiscal (tariffs.tax_scope = 'ri' | 'no_ri'; null = aplica a todos).
export const TARIFA_AEREA_CORTE = Date.parse("2026-09-25T00:00:00-03:00");
// Pakistán y Bangladesh (04/10/2026): solo aéreo courier, mínimo facturable 50 kg y tarifa propia
// (service_key "aereo_a_pk_bd" en tariffs; si todavía no se cargó, se usa TARIFA_PK_BD).
export const ORIGENES_PK_BD = ["Pakistán", "Bangladesh"];
export const esPkBd = (origin) => ORIGENES_PK_BD.includes(origin);
export const SVC_PK_BD = "aereo_a_pk_bd";
export const TARIFA_PK_BD = [
  { service_key: SVC_PK_BD, type: "rate", label: "50 - 100 kg", min_qty: 0, max_qty: 100, rate: 18, cost: 0, unit: "kg", sort_order: 1 },
  { service_key: SVC_PK_BD, type: "rate", label: "+100 kg", min_qty: 100, max_qty: null, rate: 17, cost: 0, unit: "kg", sort_order: 2 },
];
export const COSTO_MARITIMO_B_USA = 2000;
export const costoMaritimoBUsa = (config) => { const v = Number(config?.costo_maritimo_b_usa); return v > 0 ? v : COSTO_MARITIMO_B_USA; };
// Costo real del aéreo courier (20/10/2026): sale de la tarifa DHL que cargó el agente de China en
// su panel. /api/agente/tarifas la copia a `tariffs` con service_key "costo_aereo_dhl" cada vez que
// el agente guarda (o desde Tarifas → Actualizar): rate = USD/kg del agente, cost = ese valor más
// el costo financiero de los anticipos a cuenta corriente (calc_config.costo_financiero_pct).
// Se toma el rango DHL que corresponde a los kg facturables (los rangos del agente son inclusivos:
// 1-5, 6-10, 11-24, 25-500 → el que tenga el "desde" más alto que no supere los kg).
export const SVC_COSTO_DHL = "costo_aereo_dhl";
export function costoAereoDhl(tariffs, kg, refMs = Date.now()) {
  const act = (t) => (t.effective_from == null || Date.parse(t.effective_from) <= refMs) && (t.effective_to == null || refMs < Date.parse(t.effective_to));
  const rows = (tariffs || []).filter((t) => t.service_key === SVC_COSTO_DHL && act(t)).sort((a, b) => Number(a.min_qty || 0) - Number(b.min_qty || 0));
  if (!rows.length) return null;
  let r = rows[0];
  for (const x of rows) if (kg >= Number(x.min_qty || 0)) r = x;
  return { rate: Number(r.rate || 0), cost: Number(r.cost || 0), row: r };
}
export const svcAereoDe = (origin) => (esPkBd(origin) ? SVC_PK_BD : "aereo_a_china");
// Mínimo propio del cliente (11/12/2026): clients.min_kg_aereo pisa el mínimo general del aéreo desde
// China (0 = sin mínimo: se cobra lo que pesa). Estados Unidos y Pakistán/Bangladesh no cambian.
export const minKgPropio = (client) => { const v = client?.min_kg_aereo; return v == null || v === "" || !(Number(v) >= 0) ? null : Number(v); };
export const minKgAereoDe = (origin, refMs = Date.now(), client = null) => (esPkBd(origin) ? 50 : origin === "USA" ? 25 : (minKgPropio(client) ?? (refMs >= TARIFA_AEREA_CORTE ? 10 : 5)));
// Recargo por sobrepeso que se le cobra al cliente: USD 40 por pieza para ops creadas desde el
// 03/10/2026 (antes 35). Las ops anteriores mantienen 35.
export const SOBREPESO_CORTE = Date.parse("2026-10-03T00:00:00-03:00");
export const sobrepesoUsdPieza = (refMs = Date.now()) => (refMs >= SOBREPESO_CORTE ? 40 : 35);
// Piezas que pagan el recargo por manejo del courier: más de 24 kg reales o girth (lado más largo +
// 2×(los otros dos)) mayor a 260 cm. El girth toma el lado MÁS LARGO como largo, como lo mide el
// courier, sin importar en qué orden se cargaron las medidas (59×54×45 da 257 en cualquier orden).
export const piezasConSobrepeso = (pkgs) => (Array.isArray(pkgs) ? pkgs : []).reduce((n, p) => {
  // Fila cargada por volumen total (calculadora del admin, 26/11/2026): no se sabe cuántas piezas son
  // ni cuánto mide o pesa cada una, así que no se le puede calcular el recargo (se pone a mano).
  if (p.por_volumen) return n;
  const q = Number(p.quantity || 1);
  const gw = Number(p.gross_weight_kg || 0);
  const l = Number(p.length_cm || 0), w = Number(p.width_cm || 0), h = Number(p.height_cm || 0);
  const mx = Math.max(l, w, h);
  const girth = l && w && h ? mx + 2 * (l + w + h - mx) : 0;
  return n + ((gw > 24 || girth > 260) ? q : 0);
}, 0);
// Sobrepeso que el courier cobró en un vuelo, repartido entre sus operaciones (17/12/2026): por las
// piezas que dan sobrepeso en cada una; si ninguna da, por kilos; si tampoco hay kilos, en partes
// iguales. ops = [{ id, piezas, kg }]. Devuelve { [id]: usd } con dos decimales que suman el total.
export function repartirSobrepeso(total, ops) {
  const lista = Array.isArray(ops) ? ops : [];
  const t = Math.round(Number(total || 0) * 100) / 100;
  const out = Object.fromEntries(lista.map((o) => [o.id, 0]));
  if (!(t > 0) || !lista.length) return out;
  const suma = (k) => lista.reduce((s, o) => s + Math.max(0, Number(o[k] || 0)), 0);
  const campo = suma("piezas") > 0 ? "piezas" : suma("kg") > 0 ? "kg" : null;
  const base = campo ? suma(campo) : lista.length;
  const conParte = lista.filter((o) => (campo ? Number(o[campo] || 0) > 0 : true));
  let dado = 0;
  conParte.forEach((o, i) => {
    const v = i === conParte.length - 1 ? Math.round((t - dado) * 100) / 100 : Math.round(t * ((campo ? Number(o[campo]) : 1) / base) * 100) / 100;
    out[o.id] = v; dado += v;
  });
  return out;
}
export const bateriaUsdKg = (isRI, refMs = Date.now()) => (refMs >= TARIFA_AEREA_CORTE ? 1 : (isRI ? 2 : 1));
// Recargo por ítems de factura (26/10/2026): la factura de exportación courier admite 8 renglones
// (RG 5608). Si el cliente declara más, USD 5 por cada ítem de más. Cuando la factura del vuelo
// se presenta, la op guarda cuántos renglones le quedaron (operations.invoice_items_count): si la
// compresión la dejó en 8 o menos sin forzar, el recargo se saca; si no, se cobra sobre lo que quedó.
// Solo ops creadas desde el corte.
export const MAX_ITEMS_FACTURA = 8;
export const RECARGO_ITEM_USD = 5;
export const RECARGO_ITEMS_CORTE = Date.parse("2026-10-26T00:00:00-03:00");
// ── Seguro de carga (12/11/2026, pedido de Bautista) ─────────────────────────────────────────────
// Antes: 1 % de (mercadería + flete certificado), sin mínimo. Ahora, para operaciones y cotizaciones
// nuevas: mínimo USD 5 y el porcentaje sube con el valor por kilo de la mercadería (un paquete caro y
// liviano es el que más duele perder): hasta 50 USD/kg 1 % · 50–100 1,5 % · 100–200 2 % · 200–300 2,5 % ·
// más de 300 3 %. Las operaciones creadas antes del corte siguen con el 1 % (no se les cambia el
// presupuesto). Esto es SOLO lo que se cobra: la base de impuestos usa siempre el 1 %.
export const SEGURO_CORTE = Date.parse("2026-11-12T03:00:00Z");
export const SEGURO_MIN_USD = 5;
export const seguroPctDe = (usdKg) => (usdKg > 300 ? 0.03 : usdKg >= 200 ? 0.025 : usdKg >= 100 ? 0.02 : usdKg >= 50 ? 0.015 : 0.01);
export function seguroCarga({ fob, certFlete, kg, refMs = Date.now() }) {
  const f = Number(fob || 0), base = f + Number(certFlete || 0);
  if (refMs < SEGURO_CORTE) return { seguro: base * 0.01, pct: 0.01 };
  const pct = Number(kg) > 0 ? seguroPctDe(f / Number(kg)) : 0.01;
  return { seguro: f > 0 ? Math.max(base * pct, SEGURO_MIN_USD) : base * 0.01, pct };
}

export const recargoItems = (n, refMs = Date.now()) => (refMs >= RECARGO_ITEMS_CORTE ? Math.max(0, Number(n || 0) - MAX_ITEMS_FACTURA) * RECARGO_ITEM_USD : 0);
export const tarifaAplica = (t, isRI) => !t.tax_scope || (t.tax_scope === "ri") === !!isRI;
// Gasto documental / desaduanaje por CIF (USD, + IVA 21%). Desde el corte: USD 65 fijo hasta CIF 100.
export const tablaDesaduanaje = (refMs = Date.now()) => (refMs >= TARIFA_AEREA_CORTE
  ? [[100, 65], [400, 72], [800, 84], [1000, 96], [Infinity, 120]]
  : [[5, 0], [9, 36], [20, 50], [50, 58], [100, 65], [400, 72], [800, 84], [1000, 96], [Infinity, 120]]);

// Franquicia del régimen courier para uso personal (30/11/2026): los primeros USD 400 de valor FOB del
// envío no pagan derechos de importación ni tasa de estadística, solo IVA; el excedente tributa normal.
// Se marca por operación (operations.franquicia_usd) y vale solo en el aéreo A.
export const FRANQUICIA_COURIER_USD = 400;
export const franquiciaDe = (op) => { const f = Number(op?.franquicia_usd || 0); return f > 0 && op?.channel === "aereo_blanco" ? f : 0; };
// Base de derechos y estadística de un producto: su valor en aduana menos la parte de la franquicia que
// le toca (repartida por FOB). El IVA se sigue calculando sobre el valor en aduana completo.
export const baseConFranquicia = (iCif, pct, franq, fobTotal) => (franq > 0 ? Math.max(0, iCif - Math.min(franq, Number(fobTotal || 0)) * pct) : iCif);

export function calcOpBudget(op, items, pkgs, tariffs, config, clientOverrides, client, declaredItems = []) {
  const totalFob = items.reduce((s, it) => s + Number(it.unit_price_usd || 0) * Number(it.quantity || 1), 0);

  let pf = 0, totCBM = 0, totGW = 0;
  pkgs.forEach(p => {
    const q = Number(p.quantity || 1);
    const gw = Number(p.gross_weight_kg || 0);
    const l = Number(p.length_cm || 0);
    const w = Number(p.width_cm || 0);
    const h = Number(p.height_cm || 0);
    const b = gw * q;
    const v = l && w && h ? ((l * w * h) / 5000) * q : 0;
    pf += Math.max(b, v);
    totGW += b;
    totCBM += l && w && h ? ((l * w * h) / 1000000) * q : 0;
  });

  const isBlanco = op.channel?.includes("blanco");
  const isAereo = op.channel?.includes("aereo");
  const isMaritimo = op.channel?.includes("maritimo");
  const isUSA = op.origin === "USA";
  const isRI = client?.tax_condition === "responsable_inscripto";

  const svcKey = op.channel === "aereo_blanco" ? svcAereoDe(op.origin) :
    op.channel === "maritimo_blanco" ? "maritimo_a_china" :
    "maritimo_b";

  // Aéreo (blanco/courier): cobra por peso facturable (max bruto/volumétrico). Mínimo USA 1 kg, China 5 kg.
  // Marítimo:
  //   maritimo_blanco = LCL/FCL → mínimo 1 m³ por orden (subió de 0,5 el 10/08/2026).
  //   maritimo_negro  = Integral → cobra el CBM real, con mínimo de USD 100 (ver abajo).
  // Minimo facturable aereo: 25 kg desde USA (12/09/2026), 5 kg desde China.
  const tariffRefMs = op.created_at ? Date.parse(op.created_at) : Date.now();
  const aereoMinKg = minKgAereoDe(op.origin, tariffRefMs, client);
  // Recargo por manejo del courier (solo aéreo): USD 40 POR PIEZA (35 en ops anteriores al 03/10/2026) cuando el bulto pesa más de
  // 24 kg reales o su girth (lado más largo + 2×(los otros dos)) supera 260 cm. Va como ítem separado
  // ("Recargo por sobrepeso"), NO dentro de la tarifa de flete. Regla del 11/08/2026.
  const overweightPieces = isAereo ? piezasConSobrepeso(pkgs) : 0;
  // Lo que el courier cobró de sobrepeso por esta op (17/12/2026) se traslada tal cual al cliente.
  // Nunca menos que lo estimado por la regla: un presupuesto no baja.
  const overweightReal = isAereo ? Math.max(0, Number(op.sobrepeso_real_usd) || 0) : 0;
  const overweightSurcharge = Math.max(overweightPieces * sobrepesoUsdPieza(tariffRefMs), overweightReal);
  const fleteAmt = isAereo
    ? Math.max(pf, aereoMinKg)
    : (op.channel === "maritimo_blanco" ? Math.max(totCBM, 1) : totCBM);

  // Devuelve { rate, cost } del bracket aplicable. Si hay override por cliente, sobreescribe SOLO el rate (cost queda).
  // OJO: solo type='rate' (los 'special' como baterías se aplican aparte como adicional, no como tarifa base).
  // Fecha de referencia para la vigencia de tarifas: la fecha de creación de la op.
  // Las ops ya creadas usan la tarifa que regía cuando se crearon (no la actual);
  // sin op.created_at (cotización nueva) → ahora → tarifa vigente.
  const tariffActive = (t) =>
    (t.effective_from == null || Date.parse(t.effective_from) <= tariffRefMs) &&
    (t.effective_to == null || tariffRefMs < Date.parse(t.effective_to));
  const getRateAndCost = (sk, amt) => {
    let rates = tariffs.filter(t => t.service_key === sk && t.type === "rate" && tariffActive(t) && tarifaAplica(t, isRI));
    if (!rates.length && sk === SVC_PK_BD) rates = TARIFA_PK_BD;
    for (const r of rates) {
      const min = Number(r.min_qty || 0);
      const max = r.max_qty != null ? Number(r.max_qty) : Infinity;
      if (amt >= min && amt < max) {
        const ov = (clientOverrides || []).find(o => o.tariff_id === r.id);
        return { rate: ov ? Number(ov.custom_rate) : Number(r.rate), cost: Number(r.cost || 0) };
      }
    }
    if (rates.length) {
      const last = rates[rates.length - 1];
      return { rate: Number(last.rate), cost: Number(last.cost || 0) };
    }
    return { rate: 0, cost: 0 };
  };

  // Tarifa: toma del service_key calculado arriba. Respeta client_tariff_overrides → permite
  // tarifa preferencial por cliente.
  const rc = getRateAndCost(svcKey, fleteAmt);
  const fleteRate = rc.rate;
  // Marítimo Integral desde USA: se vende igual que desde China, pero el costo es otro
  // (USD 2.000/m³ en todos los rangos, 04/10/2026). Editable en Tarifas → Estados Unidos.
  // Aéreo courier: costo por el rango DHL del agente (si todavía no se sincronizó, el cost de la tarifa).
  const dhl = svcKey === "aereo_a_china" ? costoAereoDhl(tariffs, fleteAmt, tariffRefMs) : null;
  const fleteCostRate = svcKey === "maritimo_b" && isUSA ? costoMaritimoBUsa(config) : dhl ? dhl.cost : rc.cost;
  let flete = fleteAmt * fleteRate;
  let fleteCost = fleteAmt * fleteCostRate; // costo real del flete para Argencargo
  // Recargo por baterías: solo aéreo A (Courier Comercial). USD 2/kg facturable si el cliente
  // es responsable inscripto, USD 1/kg si es monotributista o consumidor final (11/09/2026).
  // Se devuelve aparte (battExtra) para poder mostrarlo como línea propia, pero
  // queda incluido en `flete` para no alterar los totales/budget existentes.
  const battExtra = (op.channel === "aereo_blanco" && op.has_battery) ? fleteAmt * bateriaUsdKg(isRI, tariffRefMs) : 0;
  flete += battExtra;
  // Recargo por ítems de factura (ver recargoItems): también aparte y dentro de `flete`.
  const itemsCount = op.channel === "aereo_blanco" ? (op.invoice_items_count != null ? Number(op.invoice_items_count) : items.length) : 0;
  const itemsExtra = op.channel === "aereo_blanco" ? recargoItems(itemsCount, tariffRefMs) : 0;
  flete += itemsExtra;

  const certFlRate = isAereo
    ? (isRI ? (config.cert_flete_aereo_real || 2.5) : (config.cert_flete_aereo_ficticio || 3.5))
    : (config.cert_flete_maritimo_ficticio || 100);

  const certFlAmt = isAereo
    ? (isRI ? totGW * certFlRate : Math.max(pf, aereoMinKg) * certFlRate)
    : totCBM * certFlRate;

  // Seguro: solo aplica a canal A (Courier Comercial / Marítimo LCL/FCL).
  // Canal B (Integral AC) no lo cobra al cliente — se devuelve 0 para que no aparezca en cotizaciones.
  // Lo que se cobra sale de seguroCarga (mínimo + escala por valor por kilo desde el 12/11/2026); para la
  // base de impuestos (CIF) el seguro sigue siendo el 1 %, que es lo que toma la Aduana.
  const seguroAduana = isBlanco ? (totalFob + certFlAmt) * 0.01 : 0;
  const seguro = isBlanco ? seguroCarga({ fob: totalFob, certFlete: certFlAmt, kg: totGW, refMs: tariffRefMs }).seguro : 0;
  const cif = totalFob + certFlAmt + seguroAduana;

  const getDesembolso = (c) => {
    const table = tablaDesaduanaje(tariffRefMs);
    for (const [max, amt] of table) if (c < max) return amt;
    return 120;
  };

  // RI (aéreo blanco): los impuestos se calculan sobre el VALOR DECLARADO a Aduana,
  // no sobre el valor real que cargó el cliente. Escalamos cada item al total declarado
  // (proporcional — robusto a la re-agrupación de la compresión; las tasas DIE/TE/IVA por
  // item se conservan). Para no-RI la subfacturación es margen del admin → impuestos sobre real.
  let taxItems = items, taxFob = totalFob, taxCif = cif;
  if (isRI && isBlanco && Array.isArray(declaredItems) && declaredItems.length > 0) {
    const declTotal = declaredItems.reduce((s, d) => s + Number(d.quantity || 0) * Number(d.unit_price_declared_usd || 0), 0);
    if (declTotal > 0 && totalFob > 0) {
      const r = declTotal / totalFob;
      taxItems = items.map(it => ({ ...it, unit_price_usd: Number(it.unit_price_usd || 0) * r }));
    }
  }
  // Antidumping calzado: se aplica DESPUÉS del escalado RI-declarado, como piso — si el valor
  // declarado (o el real) de un item de calzado sigue por debajo del piso, se sube al piso.
  if (isBlanco) taxItems = applyAntidumpingFloor(taxItems, config);
  if (taxItems !== items) {
    taxFob = taxItems.reduce((s, it) => s + Number(it.unit_price_usd || 0) * Number(it.quantity || 1), 0);
    taxCif = taxFob + certFlAmt + (taxFob + certFlAmt) * 0.01;
  }

  let totalTax = 0;
  // Componentes del impuesto, para quien necesite mostrar el desglose línea por línea
  // (link de cotización, cards). Solo se llena en canal blanco.
  const taxDetail = { derechos: 0, tasaE: 0, iva: 0, internos: 0, ivaAdic: 0, iigg: 0, iibb: 0, desembolso: 0, ivaDesembolso: 0, items: [] };
  if (itemsExtra > 0) { taxDetail.itemsExtra = itemsExtra; taxDetail.itemsCount = itemsCount; }
  const franq = franquiciaDe(op);
  if (franq > 0) taxDetail.franquicia = Math.min(franq, taxFob);
  if (isBlanco) {
    taxItems.forEach(it => {
      const itemFob = Number(it.unit_price_usd || 0) * Number(it.quantity || 1);
      const pct = taxFob > 0 ? itemFob / taxFob : 1;
      const iCert = certFlAmt * pct;
      const iSeg = (itemFob + iCert) * 0.01;
      const iCif = itemFob + iCert + iSeg;
      // Importante: chequear null/"" explícito — el || trataba el 0 como falsy y caía al default 21%.
      // Si el admin explícitamente setea iva_rate=0, ese 0 es el valor correcto.
      const dr = (it.import_duty_rate==null||it.import_duty_rate==="")?0:Number(it.import_duty_rate)/100;
      const te = (it.statistics_rate==null||it.statistics_rate==="")?0:Number(it.statistics_rate)/100;
      const ivaR = (it.iva_rate==null||it.iva_rate==="")?0.21:Number(it.iva_rate)/100;
      const iBase = baseConFranquicia(iCif, pct, franq, taxFob);
      const die = iBase * dr;
      const tasa = iBase * te;
      const bi = iCif + die + tasa;
      const iva = bi * ivaR;
      const intR = tasaInternos(it.internos_rate);
      const internos = bi * intR;
      let t = die + tasa + iva + internos;
      taxDetail.derechos += die; taxDetail.tasaE += tasa; taxDetail.iva += iva; taxDetail.internos += internos;
      // Detalle por producto (para mostrar el desglose item por item cuando las alícuotas difieren).
      // gastoDoc se completa mas abajo con el desembolso prorrateado por el FOB del item, asi el
      // portal puede mostrar el subtotal real de cada producto y no solo los impuestos.
      const det = { description: it.description || null, drPct: dr * 100, tePct: te * 100, ivaPct: ivaR * 100, derechos: die, tasaE: tasa, iva, gastoDoc: 0, ...(internos > 0 ? { internos, intPct: Number(it.internos_rate) } : {}) };
      taxDetail.items.push(det);
      if (isMaritimo) {
        const ivaAdicR = tasaODefault(it.iva_additional_rate, TASA_IVA_ADICIONAL);
        const iiggR = tasaODefault(it.iigg_rate, TASA_IIGG);
        const iibbR = tasaODefault(it.iibb_rate, TASA_IIBB);
        t += bi * ivaAdicR + bi * iiggR + bi * iibbR;
        taxDetail.ivaAdic += bi * ivaAdicR; taxDetail.iigg += bi * iiggR; taxDetail.iibb += bi * iibbR;
      } else {
        // Desembolso (cargo fijo de documentación) siempre aplica para canal A blanco,
        // independiente de DIE/TE/IVA del item. El IVA sobre el desembolso es 21% fijo
        // (es IVA del servicio del despachante, no del producto).
        const desemb = getDesembolso(taxCif) * pct;
        t += desemb + desemb * 0.21;
        taxDetail.desembolso += desemb; taxDetail.ivaDesembolso += desemb * 0.21;
        det.gastoDoc = desemb + desemb * 0.21; // ya viene prorrateado por `pct` (FOB del item)
      }
      totalTax += t;
    });
  }

  // RI (aéreo blanco): si el admin cargó el despacho REAL (factura del despachante/DHL),
  // los impuestos son esos valores reales — NO la fórmula. El RI ve la factura del despacho,
  // así que el presupuesto tiene que coincidir al centavo. IVA incluido (su recupero como
  // crédito fiscal es asunto del RI con su contador, no lo descontamos acá).
  // Si todavía no está cargado el despacho, queda el estimado de la fórmula (sobre declarado).
  let despachoReal = false;
  // DSI subida (22/10/2026): manda sobre todo. Cada producto toma lo que realmente se liquidó en aduana
  // (asignarDsi reparte solo, aunque en el vuelo se hayan comprimido ítems). El desaduanaje no está en
  // la DSI: si el admin cargó el real (despacho_desaduanaje_usd) va ese, si no el de la tabla.
  const dsi = op.budget_tax_detail && typeof op.budget_tax_detail === "object" ? op.budget_tax_detail.dsi : null;
  if (isRI && op.channel === "aereo_blanco" && dsi && Array.isArray(dsi.lines) && dsi.lines.length && items.length) {
    const asig = asignarDsi(dsi.lines, items);
    const desReal = Number(op.despacho_desaduanaje_usd || 0);
    const des = desReal > 0 ? desReal : taxDetail.desembolso + taxDetail.ivaDesembolso;
    const fobT = items.reduce((a, it) => a + Number(it.unit_price_usd || 0) * Number(it.quantity || 1), 0);
    taxDetail.items = items.map((it, i) => {
      const fob = Number(it.unit_price_usd || 0) * Number(it.quantity || 1);
      const pct = fobT > 0 ? fob / fobT : 1 / items.length;
      const a = asig[i];
      // El impuesto interno (concepto 417) va en su propio renglón; "otros" (conceptos raros) sigue con el IVA.
      const { internos: _i, intPct: _p, ...previo } = taxDetail.items[i] || {};
      return { ...previo, description: it.description || null, derechos: a.derechos, tasaE: a.tasaE, iva: a.iva + a.otros, gastoDoc: des * pct, dsiNcm: a.lineas, ...(a.internos > 0.005 ? { internos: a.internos, ...(a.intPct ? { intPct: a.intPct } : {}) } : {}) };
    });
    taxDetail.derechos = asig.reduce((x, a) => x + a.derechos, 0);
    taxDetail.tasaE = asig.reduce((x, a) => x + a.tasaE, 0);
    taxDetail.iva = asig.reduce((x, a) => x + a.iva + a.otros, 0);
    taxDetail.internos = asig.reduce((x, a) => x + (a.internos || 0), 0);
    if (desReal > 0) { taxDetail.desembolso = desReal; taxDetail.ivaDesembolso = 0; }
    taxDetail.dsi = dsi;
    taxDetail.confirmado = true;
    totalTax = taxDetail.derechos + taxDetail.tasaE + taxDetail.iva + taxDetail.internos + des;
    despachoReal = true;
  }
  if (!despachoReal && isRI && op.channel === "aereo_blanco") {
    const dDie = Number(op.despacho_die_usd || 0);
    const dEst = Number(op.despacho_estadistica_usd || 0);
    const dDes = Number(op.despacho_desaduanaje_usd || 0);
    const dIva = Number(op.despacho_iva_usd || 0);
    const sum = dDie + dEst + dDes + dIva;
    if (sum > 0) { totalTax = sum; despachoReal = true; }
  }

  // RI: por defecto Argencargo NO cobra los impuestos — el RI los abona directo al despachante/
  // transportista (así opera hoy casi siempre). Excepción puntual: op.ri_argencargo_collects_taxes
  // = true cuando Argencargo sí los cobra/paga, igual que cualquier otra op. El impuesto SIGUE
  // calculándose siempre (totalTax) — el RI necesita saber cuánto le va a costar — solo no se
  // suma al total que Argencargo cobra ni a su costo real cuando no lo cobra.
  // OJO: esto es SOLO de aereo A. En maritimo A Argencargo siempre paga los impuestos y despues
  // se los cobra al cliente, sea RI o no (pedido 02/08).
  const taxesBilledByArgencargo = op.channel !== "aereo_blanco" || !isRI || !!op.ri_argencargo_collects_taxes;
  const billedTax = taxesBilledByArgencargo ? totalTax : 0;

  const shipCost = op.shipping_to_door ? Number(op.shipping_cost || 0) : 0;

  // Recargo por valor de mercadería (solo canal B).
  // Se calcula vpu = valor mercadería / cantidad (peso o CBM según canal).
  // Busca en tariffs.type='surcharge' del service_key el rango que aplica.
  // merchandise_value_usd (columna de op) override items; si no está, se usa totalFob (de items).
  let surcharge = 0, surchargePct = 0;
  // Exponemos info auxiliar para que la UI muestre vpu / umbrales aunque el recargo no aplique.
  let vpu = 0, surchargeNextThreshold = null, surchargeNextRate = null, surchargeUnit = null;
  if (!isBlanco) {
    const merchVal = Number(op.merchandise_value_usd || 0) || totalFob;
    const amt = isAereo ? pf : totCBM;
    surchargeUnit = isAereo ? "kg" : "CBM";
    if (merchVal > 0 && amt > 0) {
      vpu = merchVal / amt;
      const surchs = tariffs
        .filter(t => t.service_key === svcKey && t.type === "surcharge")
        .sort((a, b) => Number(b.min_qty || 0) - Number(a.min_qty || 0));
      for (const s of surchs) {
        if (vpu >= Number(s.min_qty || 0)) {
          // Tarifa propia del cliente para este tramo de recargo (antes se ignoraba).
          const ovS = (clientOverrides || []).find(o => o.tariff_id === s.id);
          surchargePct = ovS ? Number(ovS.custom_rate) : Number(s.rate || 0);
          surcharge = Math.round(merchVal * (surchargePct / 100) * 100) / 100;
          break;
        }
      }
      // Si NO aplicó recargo, buscar cuál sería el próximo umbral (el más bajo > vpu).
      if (surchargePct === 0) {
        const ascending = [...surchs].sort((a, b) => Number(a.min_qty || 0) - Number(b.min_qty || 0));
        const next = ascending.find(s => vpu < Number(s.min_qty || 0));
        if (next) {
          surchargeNextThreshold = Number(next.min_qty || 0);
          surchargeNextRate = Number(next.rate || 0);
        }
      }
    }
  }

  // Envío a domicilio confirmado por el cliente en /retiro/[token] (delivery_cost_usd) — se suma
  // siempre acá para que sobreviva cualquier recálculo de budget_total (antes se sumaba solo una
  // vez en el POST de confirmación y se perdía apenas se recalculaba el presupuesto de la op).
  const deliveryCost = Number(op.delivery_cost_usd || 0);

  // Marítimo Integral: mínimo de servicio USD 100 (10/08/2026). Se ajusta el flete para
  // que las líneas sigan sumando el total (flete + recargo = 100 cuando el CBM es chico).
  if (op.channel === "maritimo_negro") {
    const svc = flete + surcharge;
    if (svc > 0 && svc < 100) flete += 100 - svc;
  }
  // Canal B (negro) se cobra en efectivo — redondeamos al peso/dólar entero para no
  // manejar cambio suelto (ej. 462,50 → 463).
  // El recargo por sobrepeso del aéreo se persiste en budget_surcharge (el canal blanco no
  // usaba ese campo) y entra al total como línea propia.
  if (overweightSurcharge > 0 && isBlanco) surcharge = overweightSurcharge;
  const totalAbonar = isBlanco
    ? (billedTax + flete + seguro + shipCost + deliveryCost + overweightSurcharge)
    : Math.round(flete + surcharge + shipCost + deliveryCost);

  // Costo real para Argencargo:
  //  - flete: lo que pagamos al carrier (fleteCost) — margen logístico = flete - fleteCost.
  //  - impuestos y seguro: pasan a AFIP / aseguradora (los cobramos y los pagamos, sin margen).
  //    Si el RI los paga directo (taxesBilledByArgencargo=false), tampoco son costo nuestro.
  //  - surcharge: NO tiene costo (es margen puro).
  //  - shipCost / deliveryCost (envío local): pass-through, asumimos costo = revenue (sin margen).
  const realCost = isBlanco
    ? (billedTax + fleteCost + seguro + shipCost + deliveryCost + overweightSurcharge)
    : (fleteCost + shipCost + deliveryCost);

  return { totalTax, taxDetail, taxesBilledByArgencargo, flete, battExtra, itemsExtra, itemsCount, overweightSurcharge, overweightPieces, fleteCost, fleteRate, fleteCostRate, fleteAmt, seguro, totalAbonar, realCost, shipCost, surcharge, surchargePct, vpu, surchargeUnit, surchargeNextThreshold, surchargeNextRate, despachoReal };
}

// ── Costo de cada producto puesto en Argentina ───────────────────────────────
// FOB del producto + sus impuestos + la parte que le toca del servicio (flete, seguro,
// sobrepeso, gasto documental y envío). Devuelve también el unitario, que es el número que
// sirve para decidir a cuánto vender.
//
// El reparto del servicio NO va por FOB: va por la unidad con la que se factura el flete, así
// que un producto liviano y caro no tiene que cargar el flete de uno pesado y barato. En aéreo
// eso es el peso facturable de cada bulto y en marítimo el volumen (repartirPor:"volumen"): con
// un bulto denso las dos cuentas dan muy distinto y en marítimo el peso no se cobra. Para eso
// hace falta saber qué producto viaja en qué bulto (item.package_ids). Los bultos sin producto
// asignado van a un pozo que se reparte por FOB.
//
// Vivía inline en el detalle de la operación del portal (18/09/2026). Se extrajo para que el
// link de cotización use exactamente la misma cuenta y no se separen con el tiempo, que es lo
// que ya pasó tres veces con el desglose de impuestos.
//
//   items: [{ id, description, quantity, unit_price_usd, package_ids? }]
//   pkgs:  [{ id, quantity, gross_weight_kg, length_cm, width_cm, height_cm }]
//   est:   lo que devuelve calcOpBudget
//   extra: { deliveryCost, divisor, scale, impuestosTotal, repartirPor }
//          scale ajusta al presupuesto guardado si difiere del estimado.
//          impuestosTotal cierra la cuenta cuando el canal tiene impuestos que taxDetail.items no
//          desglosa por producto (IVA adicional, IIGG e IIBB del marítimo, o un desaduanaje
//          bonificado a mano): la diferencia se reparte por FOB, que es como se calculan todos.
//          Sin él la suma por producto no daría el total de la cotización.
export function costoPuestoEnArgentina(items, pkgs, est, extra = {}) {
  if (!est || !Array.isArray(items) || items.length === 0) return [];
  const div = Number(extra.divisor) || 5000;
  const porVolumen = extra.repartirPor === "volumen";
  const scale = Number(extra.scale) || 1;
  const n = (v) => Number(v || 0);
  const fobOf = (it) => n(it.unit_price_usd) * (n(it.quantity) || 1);
  const fobTot = items.reduce((s, it) => s + fobOf(it), 0) || 1;

  // Cuánto "mide" cada bulto para el flete de este canal, y a qué productos se le imputa.
  const asignado = {};
  let sinAsignar = 0, pesoTot = 0;
  (pkgs || []).forEach((p, idx) => {
    const q = n(p.quantity) || 1;
    const gw = n(p.gross_weight_kg) * q;
    const l = n(p.length_cm), w = n(p.width_cm), h = n(p.height_cm);
    const vw = l && w && h ? ((l * w * h) / div) * q : 0;
    const cbm = l && w && h ? ((l * w * h) / 1e6) * q : 0;
    const peso = porVolumen ? cbm : Math.max(gw, vw);
    pesoTot += peso;
    const pid = p.id != null ? p.id : idx;
    const dueños = items.filter((it) => Array.isArray(it.package_ids) && it.package_ids.includes(pid));
    if (!dueños.length) { sinAsignar += peso; return; }
    // Varios productos en el mismo bulto: se reparte entre ellos por su FOB.
    const subFob = dueños.reduce((s, it) => s + fobOf(it), 0) || 1;
    dueños.forEach((it) => {
      const k = it.id != null ? it.id : items.indexOf(it);
      asignado[k] = (asignado[k] || 0) + peso * (fobOf(it) / subFob);
    });
  });

  const td = est.taxDetail || {};
  const servicio = n(est.flete) + n(est.seguro) + n(est.overweightSurcharge)
    + n(td.desembolso) + n(td.ivaDesembolso) + n(est.shipCost) + n(extra.deliveryCost);

  // Impuestos por producto que sí vienen desglosados, y el resto a repartir por FOB.
  const porItem = items.map((it, k) => { const ti = td.items?.[k]; return ti ? n(ti.derechos) + n(ti.tasaE) + n(ti.iva) + n(ti.internos) : 0; });
  const resto = extra.impuestosTotal == null ? 0 : n(extra.impuestosTotal) - porItem.reduce((s, v) => s + v, 0);

  return items.map((it, k) => {
    const clave = it.id != null ? it.id : k;
    const fob = fobOf(it);
    const porFob = fob / fobTot;
    const parte = pesoTot > 0 ? ((asignado[clave] || 0) + sinAsignar * porFob) / pesoTot : porFob;
    const impuestos = (porItem[k] + resto * porFob) * scale;
    const svc = servicio * parte * scale;
    const extras = impuestos + svc;
    const qty = n(it.quantity) || 1;
    return {
      it, qty,
      fob, fobUnit: fob / qty,
      tax: impuestos, taxUnit: impuestos / qty,
      svc, svcUnit: svc / qty,
      imp: extras, impUnit: extras / qty,
      total: fob + extras, totalUnit: (fob + extras) / qty,
    };
  });
}
