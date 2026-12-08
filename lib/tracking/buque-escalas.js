// Itinerario del buque (08/12/2026): las escalas que ya hizo, con la hora real de llegada y de
// salida, y las que le faltan con su hora estimada. Con eso el mapa del portal dibuja por dónde
// pasó de verdad el buque en vez de una ruta supuesta.
//   COSCO publica sin clave el itinerario de cada buque de sus servicios (propios y de socios).
//   Las demás navieras no tienen nada gratis: esos buques se cargan a mano en vessel_schedules
//   con fuente "manual" y el cron no los toca.
// Forma de cada escala: { puerto, llega, sale, lr, sr } con horas locales del puerto
// ("AAAA-MM-DD HH:MM"); lr / sr = la llegada / la salida ya ocurrió (no es estimada).
import { AGENTE } from "./maritimo";

const BASE = "https://elines.coscoshipping.com";
const DIA = 86400000;
const pedir = async (url) => {
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": AGENTE }, cache: "no-store" });
  if (!r.ok) return null;
  try { return await r.json(); } catch { return null; }
};
const hora = (s) => { const m = String(s || "").match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/); return m ? m[0] : null; };
const ms = (e) => Date.parse(`${String(e?.llega || e?.sale || "").replace(" ", "T")}:00Z`);

// Código interno de COSCO para un buque, por nombre exacto.
// Devuelve el código, null si COSCO no lo tiene, o undefined si no respondió (no se sabe).
export async function codigoCosco(nombre) {
  const n = String(nombre || "").trim().toUpperCase();
  if (n.length < 3) return null;
  const d = await pedir(`${BASE}/ebbase/public/general/findVesselByPrefix?prefix=${encodeURIComponent(n)}`);
  const lista = d?.data?.content;
  if (!Array.isArray(lista)) return undefined;
  return lista.find((v) => String(v?.description || "").trim().toUpperCase() === n)?.code || null;
}

// Escalas del buque según COSCO (el viaje en curso y el siguiente). Null si no respondió.
export async function escalasCosco(codigo) {
  const d = await pedir(`${BASE}/ebschedule/public/purpoShipment/vesselCode?vesselCode=${encodeURIComponent(codigo)}&period=56`);
  const filas = d?.data?.content?.data;
  if (!Array.isArray(filas)) return null;
  const out = [];
  for (const f of filas) {
    const llega = hora(f?.arrDtlocAct) || hora(f?.arrDtlocCos), sale = hora(f?.depDtlocAct) || hora(f?.depDtlocCos);
    if (!f?.protName || (!llega && !sale)) continue;
    const e = { puerto: String(f.protName).trim(), llega, sale, lr: !!hora(f.arrDtlocAct), sr: !!hora(f.depDtlocAct) };
    const u = out[out.length - 1];
    if (u && u.puerto === e.puerto && u.llega === e.llega) continue; // el fin de un viaje es el arranque del siguiente
    out.push(e);
  }
  return out;
}

// COSCO va soltando las escalas viejas: se conservan las guardadas anteriores a la primera que
// publica ahora (hasta 120 días), así el recorrido no pierde el puerto de carga a mitad del viaje.
export const fusionarEscalas = (viejas, nuevas) => {
  const antes = Array.isArray(viejas) ? viejas : [];
  if (!Array.isArray(nuevas) || !nuevas.length) return antes;
  const corte = ms(nuevas[0]);
  const previas = antes.filter((e) => {
    const t = ms(e);
    return t < corte && t > corte - 120 * DIA && !(e.puerto === nuevas[0].puerto && corte - t < 5 * DIA);
  });
  return [...previas, ...nuevas];
};
