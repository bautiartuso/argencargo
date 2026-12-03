// Impuestos de un vuelo: lo que se le paga al courier / despachante es un solo monto en pesos y se
// reparte entre las operaciones del vuelo, proporcional al impuesto CALCULADO de cada una
// (budget_taxes). Las de responsable inscripto quedan afuera, salvo que Argencargo les cobre los
// impuestos. Lo usan el editor del vuelo (admin) y "Transferencia a courier" de la CC financiera.
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

export function calcRepartoImpuestos(ops, arsPagado, tcUsado) {
  const lista = Array.isArray(ops) ? ops : [];
  const usdTotal = tcUsado > 0 ? arsPagado / tcUsado : 0;
  const esRI = (o) => o.clients?.tax_condition === "responsable_inscripto" && !o.ri_argencargo_collects_taxes;
  const participan = lista.filter((o) => !esRI(o));
  const excluidas = lista.filter(esRI);
  const baseTotal = participan.reduce((s, o) => s + Number(o.budget_taxes || 0), 0);
  const reparto = participan.map((o) => {
    const base = Number(o.budget_taxes || 0);
    const pct = baseTotal > 0 ? base / baseTotal : (participan.length ? 1 / participan.length : 0);
    return { op: o, base, pct, usd: r2(usdTotal * pct) };
  });
  return { usdTotal, participan, excluidas, baseTotal, reparto };
}

// Escribe el pago en el vuelo y el impuesto real de cada operación. El impuesto se guarda por VUELO
// (flight_operations.tax_share_*) y el costo de la op es la suma de todos sus vuelos: una op partida
// en dos vuelos acumula los dos despachos en vez de que el último reparto borre el anterior.
// flightOps = filas de flight_operations de este vuelo ({ id, operation_id }).
export async function guardarImpuestosVuelo({ dq, token, flightId, flightOps, reparto, arsPagado, tcUsado, usdTotal, fechaPago }) {
  const ahora = new Date().toISOString();
  await dq("flights", { method: "PATCH", token, filters: `?id=eq.${flightId}`, body: { cost_impuestos_ars: arsPagado, cost_impuestos_exchange_rate: tcUsado, cost_impuestos_usd: r2(usdTotal), impuestos_prorated_at: ahora } });
  for (const r of reparto) {
    const fo = (flightOps || []).find((x) => x.operation_id === r.op.id);
    if (fo) await dq("flight_operations", { method: "PATCH", token, filters: `?id=eq.${fo.id}`, body: { tax_share_usd: r.usd, tax_share_ars: r2(arsPagado * r.pct), tax_exchange_rate: tcUsado, tax_prorated_at: ahora } });
  }
  for (const r of reparto) {
    // Suma de todos los vuelos de esta op (el de ahora ya quedó guardado arriba).
    const suyos = await dq("flight_operations", { token, filters: `?operation_id=eq.${r.op.id}&select=tax_share_usd,tax_share_ars` }).catch(() => []);
    const filas = Array.isArray(suyos) ? suyos : [];
    const totUsd = r2(filas.reduce((a, x) => a + Number(x.tax_share_usd || 0), 0));
    const totArs = r2(filas.reduce((a, x) => a + Number(x.tax_share_ars || 0), 0));
    const tcProm = totUsd > 0 ? r2(totArs / totUsd) : tcUsado;
    await dq("operations", { method: "PATCH", token, filters: `?id=eq.${r.op.id}`, body: { cost_impuestos_reales: totUsd || r.usd, cost_impuestos_currency: "USD", cost_impuestos_ars: totArs || r2(arsPagado * r.pct), cost_impuestos_exchange_rate: tcProm, cost_impuestos_method: "efectivo", cost_impuestos_paid_at: fechaPago, cost_impuestos_credit_card_id: null, cost_impuestos_card_closing: null } });
  }
}
