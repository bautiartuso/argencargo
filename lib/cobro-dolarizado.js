// Cobros de operaciones en pesos que entran a la financiera (14/12/2026). Mismo criterio que Gestión de
// pagos: los dólares que de verdad dejó un cobro se saben cuando la CC dolariza esos pesos, por orden de
// llegada (primero entrado, primero salido: lib/fifo-solfin.js). Hasta ese momento vale el TC anotado en
// el cobro. Lo que salió de la cuenta en pesos, sin dolarizar, se toma al TC del cobro.
//
// El resultado se guarda en cobros_ops_dolarizacion (una fila por cobro ya dolarizado, solo admin) y se
// lee embebido junto al cobro: operation_client_payments?select=...,DOLARIZACION_EMBED.
// Este archivo no importa nada: lo usan el admin y el servidor (lib/objetivos.js). La cuenta que llena
// la tabla está en lib/cobro-dolarizado-sync.js.
export const DOLARIZACION_EMBED = "dolarizacion:cobros_ops_dolarizacion(usd_real,dolar_rate,dolar_date)";

const n = (v) => Number(v || 0);

// La fila de dolarización de un cobro, venga embebida como objeto o como lista.
export function dolarizacionDe(p) {
  const d = p?.dolarizacion;
  const f = Array.isArray(d) ? d[0] : d;
  return f && f.usd_real != null ? f : null;
}

// Dólares netos pactados: lo que entró a la cuenta (sin la comisión) al TC anotado en el cobro.
function netoPactado(p) {
  const tc = n(p.exchange_rate);
  return tc > 0 ? n(p.amount_ars) * (1 - n(p.commission_pct) / 100) / tc : 0;
}

// Diferencia de cambio ya realizada de un cobro: dólares reales menos los pactados.
// Positiva = la dolarización rindió más que el TC anotado. 0 mientras falte dolarizar.
export function difCambioCobro(p) {
  const d = dolarizacionDe(p);
  if (!d || p.currency !== "ARS" || !(n(p.exchange_rate) > 0)) return 0;
  return n(d.usd_real) - netoPactado(p);
}

// Cobro en pesos a la financiera cuyos pesos todavía no salieron todos de la cuenta.
export const faltaDolarizar = (p) => p?.currency === "ARS" && p?.ars_destination === "financiera" && !dolarizacionDe(p);
