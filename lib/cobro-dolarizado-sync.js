// Llena cobros_ops_dolarizacion a partir de la CC de la financiera (ver lib/cobro-dolarizado.js).
// Solo para el navegador: usa la sesión del admin.
import { dq } from "./sb-client";
import { fifoSolfin } from "./fifo-solfin";

const n = (v) => Number(v || 0);
const r2 = (x) => Math.round(x * 100) / 100;

// De los movimientos en pesos de la CC a lo que debería haber guardado: una fila por cobro de operación
// cuyos pesos ya salieron todos. movs: id, date, created_at, type, currency, net_amount, description,
// client_payment_id, provisional_rate.
export function calcularDolarizaciones(movs) {
  const ars = (movs || []).filter((m) => m.currency == null || m.currency === "ARS");
  const res = fifoSolfin(ars);
  const por = {};
  for (const m of ars) {
    if (m.type !== "ingreso" || !m.client_payment_id) continue;
    const f = res[m.id];
    if (!f) continue;
    const a = por[m.client_payment_id] || (por[m.client_payment_id] = { neto: 0, pendiente: 0, usd: 0, fecha: null });
    const tc = n(m.provisional_rate);
    a.neto += f.neto; a.pendiente += f.pendiente;
    a.usd += f.usd + (tc > 0 ? f.arsEnPesos / tc : 0);
    if (f.fecha && (!a.fecha || String(f.fecha) > String(a.fecha))) a.fecha = f.fecha;
  }
  const filas = [];
  for (const [id, a] of Object.entries(por)) {
    if (a.pendiente > 0.005 || !(a.usd > 0)) continue;
    const usd = r2(a.usd);
    filas.push({ client_payment_id: id, usd_real: usd, dolar_rate: Math.round(a.neto / a.usd * 10000) / 10000, dolar_date: a.fecha ? String(a.fecha).slice(0, 10) : null });
  }
  return filas;
}

const igual = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.005);

// Qué hay que escribir y qué hay que sacar para que lo guardado coincida con la cuenta de hoy.
export function diferenciasDolarizacion(filas, guardadas) {
  const antes = new Map((guardadas || []).map((g) => [g.client_payment_id, g]));
  const ahora = new Set(filas.map((f) => f.client_payment_id));
  const escribir = filas.filter((f) => {
    const g = antes.get(f.client_payment_id);
    return !g || !igual(g.usd_real, f.usd_real) || !igual(g.dolar_rate, f.dolar_rate) || String(g.dolar_date || "").slice(0, 10) !== String(f.dolar_date || "");
  });
  const sacar = [...antes.keys()].filter((id) => !ahora.has(id));
  return { escribir, sacar };
}

async function leerGuardadas(token) {
  const out = [];
  for (let off = 0; off < 50000; off += 1000) {
    const r = await dq("cobros_ops_dolarizacion", { token, filters: `?select=client_payment_id,usd_real,dolar_rate,dolar_date&order=client_payment_id.asc&limit=1000&offset=${off}` });
    if (!Array.isArray(r)) return null;
    out.push(...r);
    if (r.length < 1000) break;
  }
  return out;
}

// Deja la tabla al día con la CC. La llama el panel de la CC cada vez que carga sus movimientos (que es
// donde se anotan las dolarizaciones). movs tiene que traer TODOS los movimientos, no una página.
export async function sincronizarDolarizacionOps(token, movs) {
  if (!Array.isArray(movs) || !movs.some((m) => m.client_payment_id)) return 0;
  const guardadas = await leerGuardadas(token);
  if (!guardadas) return 0;
  const { escribir, sacar } = diferenciasDolarizacion(calcularDolarizaciones(movs), guardadas);
  const ahora = new Date().toISOString();
  for (let i = 0; i < escribir.length; i += 200) {
    await dq("cobros_ops_dolarizacion", { method: "POST", token, filters: "?on_conflict=client_payment_id", body: escribir.slice(i, i + 200).map((f) => ({ ...f, updated_at: ahora })), headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
  }
  for (let i = 0; i < sacar.length; i += 100) {
    await dq("cobros_ops_dolarizacion", { method: "DELETE", token, filters: `?client_payment_id=in.(${sacar.slice(i, i + 100).join(",")})` });
  }
  return escribir.length + sacar.length;
}
