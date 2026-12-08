// Comisión del vendedor (acordada el 08/12/2026).
// Sin sueldo fijo: un porcentaje sobre TODO el limpio del mes, según en qué escalón cae ese limpio.
// El limpio es la ganancia de las operaciones cerradas y cobradas del todo, menos los gastos del mes.
// Los escalones ([{ desde, pct }], de menor a mayor) NO están en el código: viven en la base
// (crm_ajustes.comision_escalones) y llegan a la pantalla en la respuesta de /api/crm/objetivos.
// Archivo sin dependencias: lo usan el servidor (lib/objetivos.js) y la pantalla (app/crm/_objetivos.js).

const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;

export const escalonesValidos = (v) => (Array.isArray(v) ? v : [])
  .map((e) => ({ desde: Number(e?.desde), pct: Number(e?.pct) }))
  .filter((e) => Number.isFinite(e.desde) && Number.isFinite(e.pct) && e.desde >= 0 && e.pct >= 0)
  .sort((a, b) => a.desde - b.desde);

// Para un limpio dado: en qué escalón está, cuánto cobra y qué le falta para el siguiente.
export function comisionDe(limpio, escalones) {
  const E = escalones || [];
  const L = Math.max(0, Number(limpio || 0));
  if (!E.length) return { escalon: 0, pct: 0, comision: 0, proximo: null };
  let i = 0;
  for (let k = 0; k < E.length; k++) if (L >= E[k].desde) i = k;
  const e = E[i], sig = E[i + 1] || null;
  return {
    escalon: i, pct: e.pct, comision: r2(L * e.pct / 100),
    proximo: sig ? { desde: sig.desde, pct: sig.pct, falta: r2(sig.desde - L), comision: r2(sig.desde * sig.pct / 100) } : null,
  };
}
