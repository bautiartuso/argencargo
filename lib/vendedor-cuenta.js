// La cuenta de un vendedor (16/12/2026): lo que se le liquidó de comisión (a su favor) y lo que se le
// fue pagando —el pago de fin de mes, un adelanto o una parte— con el saldo corrido. Lo más nuevo
// arriba. `porLiquidar` son los meses con comisión que todavía no se liquidaron (el mes en curso y
// los terminados sin liquidar): se muestran aparte, no entran en el saldo.
const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;

export function armarCuenta(liqs, pagos, porLiquidar = []) {
  const movs = [
    ...(liqs || []).map((l) => ({ k: `l-${l.mes}`, tipo: "comision", fecha: String(l.liquidada_at || "").slice(0, 10), mes: l.mes, importe: r2(l.comision_usd) })),
    ...(pagos || []).map((p) => ({ k: p.id, id: p.id, tipo: "pago", fecha: String(p.fecha || "").slice(0, 10), medio: p.medio, nota: p.nota || "", importe: -r2(p.monto_usd) })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tipo === b.tipo ? 0 : a.tipo === "comision" ? -1 : 1));
  let saldo = 0;
  movs.forEach((m) => { saldo = r2(saldo + m.importe); m.saldo = saldo; });
  return {
    saldo,
    liquidado: r2((liqs || []).reduce((s, l) => s + Number(l.comision_usd || 0), 0)),
    pagado: r2((pagos || []).reduce((s, p) => s + Number(p.monto_usd || 0), 0)),
    porLiquidar: (porLiquidar || []).filter((x) => x.comision > 0).map((x) => ({ mes: x.mes, comision: r2(x.comision), enCurso: !!x.enCurso })),
    movs: movs.reverse(),
  };
}
