// Libro de la cuenta corriente que ve el cliente en el portal (11/12/2026).
//
// En la base la cuenta guarda movimientos "técnicos": cuando una importación queda lista, la deuda
// (o el saldo a favor) de la cuenta se pasa a esa importación ("applied") y, al cerrarla sin pagar,
// vuelve entera a la cuenta ("debt"). Mostrado tal cual, el saldo baja a cero y vuelve a subir en
// cada importación. Acá se rearma como un libro de debe y haber, sin tocar nada en la base:
//
//   · Importación AC-xxxx          → lo que costó (cargo)
//   · Pago operación AC-xxxx       → cada pago registrado dentro de esa importación
//   · Pago a cuenta corriente      → cada pago registrado en la cuenta
//   · ajustes y reintegros         → como están
//
// El costo de una importación ya cerrada sale de los propios movimientos (pagado − lo que esa
// importación le dejó a la cuenta), así el último saldo del libro es exactamente el de la cuenta.
// Las importaciones con saldo por pagar (listas para retirar, Gestión Integral en curso) entran con
// el costo que calcula el portal: el último saldo coincide con el "estado de cuenta" de arriba.
//
// Sin "use client" ni dependencias: se prueba con node contra datos reales.

const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const FINALES = new Set(["operacion_cerrada", "cancelada", "entregada"]);
const DE_OP = new Set(["debt", "applied", "overpayment"]);

// Día (AAAA-MM-DD) de una fecha o de un instante, en la hora del dispositivo.
export const diaDe = (v) => {
  const s = String(v || "");
  if (s.length <= 10) return s;
  const d = new Date(s);
  if (isNaN(d)) return s.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const ms = (v) => { const t = Date.parse(v || ""); return isNaN(t) ? 0 : t; };
const antes = (a, b) => (a.dia < b.dia || (a.dia === b.dia && a.ts < b.ts) ? a : b);

// movs: client_account_movements del cliente · ops: sus importaciones, cada una con `pagos`
// (operation_client_payments) · pendientes: { [op.id]: costo a cobrar } de las que todavía tienen
// saldo · neto: el número del estado de cuenta (saldo de la cuenta − lo pendiente).
export function armarLibro({ movs = [], ops = [], pendientes = {}, neto = null }) {
  const porId = {};
  for (const o of ops) porId[o.id] = o;
  // Los movimientos anteriores a julio de 2026 no guardaban la importación. El código que nombran en
  // la descripción ya no sirve (las importaciones se renumeraron): quedan como líneas sueltas, sin código.
  const opDe = (m) => (m.operation_id ? porId[m.operation_id] || null : null);

  const filas = [];
  const movsDeOp = {};
  for (const m of movs) {
    const amt = Number(m.amount_usd || 0);
    const o = DE_OP.has(m.type) ? opDe(m) : null;
    if (o) { (movsDeOp[o.id] = movsDeOp[o.id] || []).push(m); continue; }
    const base = { id: `m:${m.id}`, dia: diaDe(m.movement_date || m.created_at), ts: ms(m.created_at), orden: 1, amt, mov: m };
    if (m.type === "payment") filas.push({ ...base, tipo: "pagoCC", metodo: m.payment_method || null, recibo: m.receipt_url || null });
    else if (m.type === "adjustment") filas.push({ ...base, tipo: "ajuste" });
    else if (m.type === "refund") filas.push({ ...base, tipo: "reintegro" });
    else filas.push({ ...base, tipo: "otro", clase: m.type, code: null });
  }

  for (const o of ops) {
    const propios = movsDeOp[o.id] || [];
    const pagos = Array.isArray(o.pagos) ? o.pagos : [];
    const pendiente = pendientes[o.id] != null;
    const final = FINALES.has(o.status);
    const code = o.operation_code || "";
    const evMov = propios.map((m) => ({ dia: diaDe(m.created_at), ts: ms(m.created_at) }));
    const evPago = pagos.map((p) => {
      const dia = diaDe(p.payment_date || p.created_at);
      return { dia, ts: diaDe(p.created_at) === dia ? ms(p.created_at) : ms(`${dia}T12:00:00`) };
    });

    if (!pendiente && !final) {
      // Importación todavía en viaje: sus pagos no entran al libro; si se le aplicó saldo, se muestra tal cual.
      propios.forEach((m, i) => filas.push({ id: `m:${m.id}`, tipo: "otro", clase: m.type, code, opId: o.id, dia: evMov[i].dia, ts: evMov[i].ts, orden: 1, amt: Number(m.amount_usd || 0), mov: m }));
      continue;
    }
    if (o.status === "cancelada" && !propios.length) continue;

    const pagado = r2(pagos.reduce((s, p) => s + Number(p.amount_usd || 0), 0));
    const neta = r2(propios.reduce((s, m) => s + Number(m.amount_usd || 0), 0));
    const cargo = pendiente ? r2(pendientes[o.id]) : r2(pagado - neta);
    if (!pendiente && Math.abs(cargo) <= 0.005 && pagado <= 0.005) continue;

    const eventos = [...evMov, ...evPago];
    const respaldo = o.delivery_ready_at || o.closed_at || o.created_at;
    const primero = eventos.length ? eventos.reduce(antes) : { dia: diaDe(respaldo), ts: ms(respaldo) };

    if (cargo > 0.005) filas.push({ id: `c:${o.id}`, tipo: "cargo", code, opId: o.id, dia: primero.dia, ts: primero.ts - 1, orden: 0, amt: -cargo, pendiente });
    pagos.forEach((p, i) => { if (Math.abs(Number(p.amount_usd || 0)) > 0.005) filas.push({ id: `p:${p.id}`, tipo: "pagoOp", code, opId: o.id, dia: evPago[i].dia, ts: evPago[i].ts, orden: 1, amt: Number(p.amount_usd || 0), metodo: p.payment_method || null, recibo: p.receipt_url || null, nota: p.notes || null }); });
    // Importación vieja cuyos pagos no quedaron cargados uno por uno: lo que dejó a favor va como una sola línea.
    if (!pendiente && cargo < -0.005) filas.push({ id: `f:${o.id}`, tipo: "otro", clase: "overpayment", code, opId: o.id, dia: primero.dia, ts: primero.ts, orden: 1, amt: -cargo });
  }

  filas.sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : a.ts - b.ts || a.orden - b.orden || (a.id < b.id ? -1 : 1)));

  const suma = r2(filas.reduce((s, f) => s + f.amt, 0));
  const inicio = neto == null ? 0 : r2(Number(neto) - suma);
  if (Math.abs(inicio) > 0.01) filas.unshift({ id: "inicio", tipo: "inicio", dia: filas[0]?.dia || diaDe(new Date().toISOString()), ts: (filas[0]?.ts || 0) - 2, orden: -1, amt: inicio });

  let saldo = 0;
  for (const f of filas) { saldo = r2(saldo + f.amt); f.saldo = saldo; }
  return { filas, final: saldo, inicio };
}
