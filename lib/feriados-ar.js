// Feriados de Argentina (08/10/2026): en esos días no se coordinan retiros ni envíos. Se cargan en
// Ajustes → Feriados con país "Argentina" (tabla holidays_calendar, country="argentina"); el link de
// retiro, el bot y la agenda de Arribadas los saltean. No aparecen en el banner del portal (ese es
// para feriados de China/USA que demoran la carga).
export const PAIS_FERIADO_AR = "argentina";

// Regla fija (23/12/2026): el 25/12 y el 01/01 nunca se ofrecen, estén o no cargados en la tabla; el 24/12
// y el 31/12 se atiende en horario reducido: solo la primera franja del día.
const CERRADOS_FIJOS = ["12-25", "01-01"];
const REDUCIDOS_FIJOS = ["12-24", "12-31"];
const mesDia = (iso) => String(iso || "").slice(5, 10);
export const esCerradoFijo = (iso) => CERRADOS_FIJOS.includes(mesDia(iso));
export const esDiaReducido = (iso) => REDUCIDOS_FIJOS.includes(mesDia(iso));
// Franjas (u horas sueltas) que valen ese día: en un día reducido, solo la primera; con horas sueltas, las
// de la mañana (antes de las 12).
export function franjasDelDia(franjas, iso) {
  const l = Array.isArray(franjas) ? franjas : [];
  if (!iso || !esDiaReducido(iso) || l.length < 2) return l;
  if (l.every((f) => /^\d{2}:\d{2}$/.test(String(f)))) { const m = l.filter((h) => h < "12:00"); return m.length ? m : l.slice(0, 1); }
  return l.slice(0, 1);
}

// Filas {start_date,end_date} → Set de días "YYYY-MM-DD".
export function diasFeriados(rows) {
  const s = new Set();
  const y = new Date().getFullYear();
  for (const a of [y, y + 1]) for (const md of CERRADOS_FIJOS) s.add(`${a}-${md}`);
  for (const h of Array.isArray(rows) ? rows : []) {
    if (!h?.start_date) continue;
    let d = new Date(`${h.start_date}T12:00:00Z`);
    const fin = new Date(`${h.end_date || h.start_date}T12:00:00Z`);
    for (let i = 0; d <= fin && i < 60; i++, d = new Date(d.getTime() + 864e5)) s.add(d.toISOString().slice(0, 10));
  }
  return s;
}

export const queryFeriadosAr = (desdeIso) => `holidays_calendar?country=eq.${PAIS_FERIADO_AR}&end_date=gte.${desdeIso}&select=start_date,end_date,name&order=start_date.asc`;
