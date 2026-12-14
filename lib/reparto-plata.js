// Reparto: la plata que pasa por el repartidor, anotada en la operación de cada sistema (13/11/2026).
// · anotarCobro: el efectivo que declaró al entregar queda como cobro de la operación, igual que si se
//   cargara a mano (Argencargo: operation_client_payments; MyBox: asiento de ingreso).
// · anotarCostoViaje / quitarCostoViaje: lo que se le paga por el viaje se reparte entre las operaciones
//   que llevó, como flete local de cada una, según lo que cada cliente paga de envío (14/12/2026; antes
//   iba en partes iguales).
// Pagó de más (14/12/2026): se anota igual todo lo que pagó, la operación queda cobrada y lo que sobra
// queda como saldo a favor del cliente (antes no se anotaba nada y la operación seguía abierta).
// Regla de cuidado: si no se puede anotar (la op ya figuraba paga, no tenía saldo, no hay dólar del día)
// NO se anota nada y se devuelve el motivo, para que se revise a mano desde Admin → Reparto.
import { ac, mb, origenOficina, distanciaRecta } from "./reparto";
import { fetchDolar } from "./dolar";
import { hoyAR } from "./fecha-ar";

const filas = (r) => (Array.isArray(r?.body) ? r.body : []);
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const pesos = (n) => Math.round(Number(n || 0)).toLocaleString("es-AR");

// Dólar del día de cada sistema: Argencargo usa blue + 2 pesos; MyBox, el blue.
export async function tcDelDia() {
  try {
    const r = await fetchDolar({ cache: "no-store" });
    if (!r.ok) return null;
    const d = await r.json();
    return Number(d.venta) > 0 ? { argencargo: Number(d.venta), mybox: Number(d.venta_base || d.venta) } : null;
  } catch { return null; }
}

// Cuánto vale en dólares lo que cobró. Si pagó pesos y la cuenta queda a menos de 1 % (o USD 2) del
// saldo, se toma como pago exacto: los pesos cancelan lo que faltaba y el tipo de cambio es el que resulta.
// `exceso` es lo que pagó por encima del saldo (0 si no pagó de más).
export function valorizar(cobros, saldo, tc) {
  const usd = r2(cobros.filter((c) => c.moneda === "USD").reduce((a, c) => a + Number(c.monto || 0), 0));
  const ars = r2(cobros.filter((c) => c.moneda === "ARS").reduce((a, c) => a + Number(c.monto || 0), 0));
  if (ars > 0 && !(tc > 0)) return { error: "No se pudo leer el dólar del día" };
  let arsUsd = ars > 0 ? r2(ars / tc) : 0, tcUsado = tc;
  const falta = r2(saldo - usd);
  if (ars > 0 && falta > 0.01 && Math.abs(arsUsd - falta) <= Math.max(2, saldo * 0.01)) { arsUsd = falta; tcUsado = r2(ars / falta); }
  const total = r2(usd + arsUsd);
  return { usd, ars, arsUsd, tcUsado, total, exceso: total > saldo + 0.01 ? r2(total - saldo) : 0 };
}

// Lo que pagó de más queda como saldo a favor en la cuenta corriente del cliente: el mismo movimiento
// ("overpayment") que deja el cobro a mano cuando se elige "saldo a favor". Vale para las dos bases.
async function saldoAFavor(api, op, monto) {
  if (!op.client_id) return false;
  const previo = filas(await api(`/client_account_movements?operation_id=eq.${op.id}&type=eq.overpayment&select=id,amount_usd&limit=1`))[0];
  const cuerpo = { amount_usd: r2(Number(previo?.amount_usd || 0) + monto), description: `Excedente de ${op.operation_code}` };
  const r = previo
    ? await api(`/client_account_movements?id=eq.${previo.id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(cuerpo) })
    : await api("/client_account_movements", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ client_id: op.client_id, operation_id: op.id, type: "overpayment", ...cuerpo }) });
  return !!filas(r)[0];
}

async function cobroArgencargo(opId, cobros, quien, tc) {
  const op = filas(await ac(`/operations?id=eq.${opId}&select=id,client_id,operation_code,budget_total,debt_applied_usd,total_anticipos,credit_applied_usd,discount_applied_usd,collected_amount,is_collected,collection_currency,collection_exchange_rate,collection_method`))[0];
  if (!op) return { ok: false, motivo: "No se encontró la operación" };
  if (op.is_collected) return { ok: false, motivo: "La operación ya figuraba cobrada" };
  const previos = filas(await ac(`/operation_client_payments?operation_id=eq.${opId}&select=amount_usd`)).reduce((a, p) => a + Number(p.amount_usd || 0), 0);
  const legacyRaw = Number(op.collected_amount || 0), legacyTc = Number(op.collection_exchange_rate || 0);
  const legacy = op.collection_currency === "ARS" ? (legacyTc > 0 ? legacyRaw / legacyTc : 0) : legacyRaw;
  const cobrado = previos > 0.01 ? previos : legacy;
  const total = Number(op.budget_total || 0) + Number(op.debt_applied_usd || 0) - Number(op.total_anticipos || 0) - Number(op.credit_applied_usd || 0) - Number(op.discount_applied_usd || 0);
  const saldo = r2(total - cobrado);
  if (saldo <= 0.01) return { ok: false, motivo: "La operación no tenía saldo" };
  const v = valorizar(cobros, saldo, tc);
  if (v.error) return { ok: false, motivo: v.error };
  const hoy = hoyAR(), nota = `Cobrado por ${quien} al entregar`;
  const alta = (fila) => ac("/operation_client_payments", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(fila) }).then((r) => !!filas(r)[0]);
  // Igual que el cobro a mano: si había un cobro del registro viejo sin renglón propio, primero se preserva.
  if (previos <= 0.01 && legacy > 0.01) {
    const lb = { operation_id: opId, payment_date: hoy, amount_usd: r2(legacy), currency: op.collection_currency || "USD", payment_method: op.collection_method || "transferencia", notes: "Cobro previo (migrado del registro anterior)" };
    if (op.collection_currency === "ARS" && legacyTc > 0) { lb.amount_ars = legacyRaw; lb.exchange_rate = legacyTc; }
    if (!(await alta(lb))) return { ok: false, motivo: "No se pudo preservar el cobro previo" };
  }
  if (v.usd > 0 && !(await alta({ operation_id: opId, payment_date: hoy, amount_usd: v.usd, currency: "USD", payment_method: "efectivo", notes: nota }))) return { ok: false, motivo: "No se pudo guardar el cobro" };
  if (v.ars > 0 && !(await alta({ operation_id: opId, payment_date: hoy, amount_usd: v.arsUsd, amount_ars: v.ars, exchange_rate: v.tcUsado, currency: "ARS", payment_method: "efectivo", notes: nota }))) return { ok: false, motivo: v.usd > 0 ? "Se anotaron los dólares pero no los pesos" : "No se pudo guardar el cobro" };
  const nuevo = r2(cobrado + v.total), cubre = nuevo >= total - 0.01;
  // Pagó de más: los renglones de cobro guardan todo lo que pagó, la operación figura cobrada por lo que
  // debía y la diferencia va a su cuenta corriente (igual que el cobro a mano con "saldo a favor").
  const aFavor = v.exceso > 0.01 ? await saldoAFavor(ac, op, v.exceso) : false;
  await ac(`/operations?id=eq.${opId}`, { method: "PATCH", body: JSON.stringify({ collected_amount: cubre ? r2(total) : nuevo, collection_method: "efectivo", collection_currency: "USD", collection_date: hoy, ...(cubre ? { is_collected: true } : {}) }) });
  return { ok: true, usd: v.total, cubre, tc: v.ars > 0 ? v.tcUsado : null, ...(v.exceso > 0.01 ? { exceso: v.exceso, a_favor: aFavor } : {}) };
}

async function cobroMyBox(opId, cobros, quien, tc) {
  const op = filas(await mb(`/operations?id=eq.${opId}&select=id,client_id,operation_code,paid_at,delivered_at,delivery_cost_usd,extra_charge_usd,debt_applied_usd,credit_applied_usd,debt_registered_usd,discount_applied_usd,clients(first_name,last_name)`))[0];
  if (!op) return { ok: false, motivo: "No se encontró la operación" };
  if (op.paid_at) return { ok: false, motivo: "La operación ya figuraba cobrada" };
  const [pk, pg] = await Promise.all([mb(`/packages?operation_id=eq.${opId}&select=ingreso_usd`), mb(`/finance_entries?operation_id=eq.${opId}&type=eq.ingreso&select=amount`)]);
  const saldo = r2(filas(pk).reduce((a, p) => a + Number(p.ingreso_usd || 0), 0) + Number(op.delivery_cost_usd || 0) + Number(op.extra_charge_usd || 0) + Number(op.debt_applied_usd || 0)
    - filas(pg).reduce((a, f) => a + Number(f.amount || 0), 0) - Number(op.credit_applied_usd || 0) - Number(op.debt_registered_usd || 0) - Number(op.discount_applied_usd || 0));
  if (saldo <= 0.01) return { ok: false, motivo: "La operación no tenía saldo" };
  const v = valorizar(cobros, saldo, tc);
  if (v.error) return { ok: false, motivo: v.error };
  const cliente = `${op.clients?.first_name || ""} ${op.clients?.last_name || ""}`.trim();
  const base = { date: hoyAR(), type: "ingreso", currency: "USD", payment_method: "efectivo", is_paid: true, auto_generated: false, operation_id: opId };
  const alta = (fila) => mb("/finance_entries", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(fila) }).then((r) => !!filas(r)[0]);
  const desc = `Cobro ${op.operation_code} · ${cliente} · cobró ${quien}`;
  if (v.usd > 0 && !(await alta({ ...base, description: desc, amount: v.usd, wallet: "efectivo_usd", monto_ars: null }))) return { ok: false, motivo: "No se pudo guardar el cobro" };
  if (v.ars > 0 && !(await alta({ ...base, description: `${desc} (ARS ${pesos(v.ars)} @ ${pesos(v.tcUsado)})`, amount: v.arsUsd, wallet: "efectivo_ars", monto_ars: v.ars }))) return { ok: false, motivo: v.usd > 0 ? "Se anotaron los dólares pero no los pesos" : "No se pudo guardar el cobro" };
  const cubre = saldo - v.total <= 0.005;
  // Pagó de más, mismo criterio que Operaciones de MyBox: menos de un dólar es redondeo y queda como parte
  // del cobro; de ahí para arriba, saldo a favor del cliente.
  const redondeo = v.exceso > 0.005 && v.exceso < 1;
  const aFavor = v.exceso >= 1 ? await saldoAFavor(mb, op, v.exceso) : false;
  // Cobrada y entregada = cerrada (mismo criterio que Operaciones de MyBox).
  if (cubre || redondeo) await mb(`/operations?id=eq.${opId}`, { method: "PATCH", body: JSON.stringify({ ...(redondeo ? { extra_charge_usd: r2(Number(op.extra_charge_usd || 0) + v.exceso) } : {}), ...(cubre ? { paid_at: new Date().toISOString(), ...(op.delivered_at ? { status: "cerrada" } : {}) } : {}) }) });
  return { ok: true, usd: v.total, cubre, tc: v.ars > 0 ? v.tcUsado : null, ...(v.exceso >= 1 ? { exceso: v.exceso, a_favor: aFavor } : {}) };
}

// → { ok: true, usd, cubre, tc } | { ok: false, motivo }
export async function anotarCobro({ base, opId, cobros, quien }) {
  if (base !== "argencargo" && base !== "mybox") return null; // un retiro no es una operación
  const efectivo = (cobros || []).filter((c) => Number(c.monto) > 0);
  if (!efectivo.length) return null;
  const tc = efectivo.some((c) => c.moneda === "ARS") ? await tcDelDia() : null;
  try { return base === "mybox" ? await cobroMyBox(opId, efectivo, quien, tc?.mybox) : await cobroArgencargo(opId, efectivo, quien, tc?.argencargo); }
  catch (e) { return { ok: false, motivo: `Error al anotar: ${String(e?.message || e).slice(0, 120)}` }; }
}

// Cuánto pesa cada parada al repartir el pago del viaje (14/12/2026). No todos los envíos cuestan lo mismo:
// pesa lo que cada cliente paga de envío a domicilio (delivery_cost_usd, que sale de la distancia y el
// volumen). Si alguna operación no tiene envío cobrado, se usa para todas la distancia en línea recta desde
// la oficina; y si tampoco se puede (paradas sin ubicar), partes iguales.
export async function pesosDelViaje(paradas) {
  const ids = (base) => [...new Set(paradas.filter((p) => p.base === base).map((p) => p.operation_id))];
  const leer = (api, l) => (l.length ? api(`/operations?id=in.(${l.join(",")})&select=id,delivery_cost_usd`) : null);
  const [a, m] = await Promise.all([leer(ac, ids("argencargo")), leer(mb, ids("mybox"))]);
  const envio = {};
  for (const o of [...filas(a), ...filas(m)]) envio[o.id] = Number(o.delivery_cost_usd || 0);
  if (paradas.every((p) => envio[p.operation_id] > 0)) return { por: "envio", pesos: paradas.map((p) => envio[p.operation_id]) };
  if (paradas.every((p) => p.lat != null && p.lng != null)) {
    const oficina = await origenOficina();
    return { por: "distancia", pesos: paradas.map((p) => Math.max(500, distanciaRecta(oficina, { lat: Number(p.lat), lng: Number(p.lng) }))) };
  }
  return { por: "iguales", pesos: paradas.map(() => 1) };
}
// Pesos enteros para cada una, en proporción a su peso; la última se lleva lo que falta para llegar al total.
export function repartir(pagoArs, pesos) {
  const total = pesos.reduce((a, x) => a + x, 0);
  let resto = r2(pagoArs);
  return pesos.map((w, i) => { const parte = i === pesos.length - 1 ? r2(resto) : Math.min(resto, Math.round((pagoArs * w) / total)); resto = r2(resto - parte); return parte; });
}

// Reparte el pago del viaje (en pesos) entre sus paradas y lo anota como flete local de cada operación.
// metodo: "efectivo" | "transferencia". Devuelve por parada lo anotado (para poder deshacerlo).
export async function anotarCostoViaje({ paradas, pagoArs, metodo, quien }) {
  const tc = await tcDelDia();
  if (!tc) throw new Error("No se pudo leer el dólar del día: probá de nuevo en un rato");
  const n = paradas.length, hoy = hoyAR();
  const { por, pesos: peso } = await pesosDelViaje(paradas);
  const partes = repartir(pagoArs, peso);
  const hecho = [];
  for (let i = 0; i < n; i++) {
    const p = paradas[i], ars = partes[i];
    if (!(ars > 0)) continue;
    if (p.base === "mybox") {
      const usd = r2(ars / tc.mybox);
      const ins = await mb("/finance_entries", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ date: hoy, type: "gasto", description: `Envío a domicilio · ${p.operation_code} · ${quien} (ARS ${pesos(ars)} @ ${pesos(tc.mybox)})`, amount: usd, currency: "USD", payment_method: metodo, wallet: metodo === "transferencia" ? "banco_ars" : "efectivo_ars", monto_ars: ars, category: "envio_domicilio", is_paid: true, auto_generated: false, operation_id: p.operation_id }) });
      const id = filas(ins)[0]?.id;
      if (id) hecho.push({ parada_id: p.id, costo: { ars, usd, tc: tc.mybox, asiento: id, por } });
    } else {
      const usd = r2(ars / tc.argencargo);
      const op = filas(await ac(`/operations?id=eq.${p.operation_id}&select=cost_flete_local,cost_flete_local_ars,cost_flete_local_currency`))[0];
      if (!op) continue;
      // Si ya había un flete local cargado en dólares, se suma solo el valor en dólares.
      const enPesos = !(Number(op.cost_flete_local) > 0) || op.cost_flete_local_currency === "ARS";
      const r = await ac(`/operations?id=eq.${p.operation_id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({
        cost_flete_local: r2(Number(op.cost_flete_local || 0) + usd),
        ...(enPesos ? { cost_flete_local_ars: r2(Number(op.cost_flete_local_ars || 0) + ars), cost_flete_local_currency: "ARS", cost_flete_local_exchange_rate: tc.argencargo, cost_flete_local_method: metodo } : {}),
        cost_flete_local_paid_at: new Date().toISOString(),
      }) });
      if (filas(r)[0]) hecho.push({ parada_id: p.id, costo: { ars, usd, tc: tc.argencargo, en_pesos: enPesos, por } });
    }
  }
  return hecho;
}

// Deshace lo anotado por anotarCostoViaje (viaje marcado como no pagado).
export async function quitarCostoViaje(paradas) {
  for (const p of paradas) {
    const c = p.costo;
    if (!c) continue;
    if (p.base === "mybox") { if (c.asiento) await mb(`/finance_entries?id=eq.${c.asiento}`, { method: "DELETE" }); continue; }
    const op = filas(await ac(`/operations?id=eq.${p.operation_id}&select=cost_flete_local,cost_flete_local_ars`))[0];
    if (!op) continue;
    const usd = Math.max(0, r2(Number(op.cost_flete_local || 0) - Number(c.usd || 0)));
    await ac(`/operations?id=eq.${p.operation_id}`, { method: "PATCH", body: JSON.stringify({ cost_flete_local: usd || null, ...(c.en_pesos ? { cost_flete_local_ars: Math.max(0, r2(Number(op.cost_flete_local_ars || 0) - Number(c.ars || 0))) || null } : {}), ...(usd ? {} : { cost_flete_local_paid_at: null }) }) });
  }
}
