// Dónde y en qué horarios se retira una carga (12/11/2026).
// Marítimo LCL/FCL (canal maritimo_blanco) se retira en el depósito de Conesa, con sus propias franjas. Todo lo demás sigue retirándose en la oficina, con las franjas de siempre. La dirección de
// la oficina sale de gi_settings; la del depósito está acá porque es exclusiva de LCL/FCL.
// Lo usan el link de retiro, /api/entrega, los formularios del admin y la herramienta del bot:
// si cambia el lugar o un horario, se cambia SOLO acá.
import { OFICINA, oficinaEn, oficinaTxt } from "./oficina";
import { franjasDelDia } from "./feriados-ar";

export const FRANJAS_OFICINA = ["10:00 a 12:00", "12:00 a 14:00", "14:00 a 16:00", "16:00 a 18:00"];
export const FRANJAS_PROPIO = ["10:00 a 13:00", "13:00 a 16:00", "16:00 a 19:00"];
export const DEPOSITO_LCLFCL = {
  address: "Conesa 3664",
  locality: "Núñez, CABA",
  // 12/11/2026 (tercera versión, pedido de Bautista): todas de una hora y cuarto, la primera a las 9, corte
  // de 13 a 14 y la última termina 16:30. La mañana cierra 12:45 (tres franjas de 1 h 15 desde las 9).
  hours: "Lunes a viernes de 9 a 13 y de 14 a 16:30",
  franjas: ["09:00 a 10:15", "10:15 a 11:30", "11:30 a 12:45", "14:00 a 15:15", "15:15 a 16:30"],
};

export const esLclFcl = (channel) => String(channel || "") === "maritimo_blanco";

// Retiro propio de un contenedor marítimo (04/12/2026): la carga de ese contenedor se retira en otra
// dirección y el cliente elige una HORA, no una franja. Los datos están en maritime_containers
// (retiro_address, retiro_locality, retiro_hours, retiro_horas); `esp` es lo que devuelve retiroEspecialDe.
export const SEL_RETIRO_ESPECIAL = "operation_id,maritime_containers(retiro_address,retiro_locality,retiro_hours,retiro_horas)";
export const consultaRetiroEspecial = (opIds) => `maritime_shipments?operation_id=in.(${(opIds || []).filter(Boolean).join(",")})&select=${SEL_RETIRO_ESPECIAL}`;
export function retiroEspecialDe(cont) {
  if (!cont || !String(cont.retiro_address || "").trim()) return null;
  const horas = (Array.isArray(cont.retiro_horas) ? cont.retiro_horas : []).filter((h) => /^\d{2}:\d{2}$/.test(String(h)));
  if (!horas.length) return null;
  return { address: String(cont.retiro_address).trim(), locality: String(cont.retiro_locality || "").trim(), hours: String(cont.retiro_hours || "").trim(), horas };
}
// Filas de consultaRetiroEspecial → { [operation_id]: esp }
export function mapaRetiroEspecial(rows) {
  const m = {};
  (Array.isArray(rows) ? rows : []).forEach((r) => { const e = retiroEspecialDe(r?.maritime_containers); if (e && r.operation_id && !m[r.operation_id]) m[r.operation_id] = e; });
  return m;
}
// Dos cargas se coordinan juntas solo si se retiran en el mismo lugar.
export const claveLugar = (channel, esp = null) => (esp ? `esp:${esp.address}` : esLclFcl(channel) ? "lclfcl" : "oficina");

// modo: "oficina" (el cliente pasa a retirar) | "propio" (se la llevamos).
// dia (YYYY-MM-DD), opcional: en un día de horario reducido (24/12, 31/12) devuelve solo lo que vale ese día.
export const franjasRetiro = (channel, modo = "oficina", esp = null, dia = null) => franjasDelDia(modo === "propio" ? FRANJAS_PROPIO : esp ? esp.horas : esLclFcl(channel) ? DEPOSITO_LCLFCL.franjas : FRANJAS_OFICINA, dia);

// { address, locality, hours, nombre: "oficina" | "depósito", lclfcl, especial }
// dia (YYYY-MM-DD) = el día del retiro; sin día, hoy. Hace falta por la mudanza de la oficina (lib/oficina).
export function lugarRetiro(channel, settings = {}, esp = null, dia = null) {
  if (esp) return { address: esp.address, locality: esp.locality, hours: esp.hours, nombre: "depósito", lclfcl: false, especial: true };
  if (esLclFcl(channel)) return { address: DEPOSITO_LCLFCL.address, locality: DEPOSITO_LCLFCL.locality, hours: DEPOSITO_LCLFCL.hours, nombre: "depósito", lclfcl: true };
  const o = oficinaEn(dia);
  if (o.anterior) return { address: o.address, locality: o.locality, hours: settings?.office_hours || "", nombre: "oficina", lclfcl: false, anterior: true };
  return { address: settings?.office_address || OFICINA.address, locality: settings?.office_locality || OFICINA.locality, hours: settings?.office_hours || "", nombre: "oficina", lclfcl: false };
}
// " en Quesada 2678, Núñez," para el mensaje de un retiro ya coordinado.
export const enLugar = (l) => ` en ${l.address}${l.locality ? `, ${l.locality.split(",")[0]}` : ""},`;
// La dirección para un aviso sin día elegido ("lista para retirar en …").
export function lugarRetiroTxt(channel, esp = null) {
  const l = lugarRetiro(channel, {}, esp);
  return l.lclfcl || l.especial ? `${l.address}${l.locality ? `, ${l.locality.split(",")[0]}` : ""}` : oficinaTxt();
}

// "08:30 a 10:00" → "8:30 a 10" (para los mensajes).
export const franjaCorta = (f) => String(f || "").replace(/:00/g, "").replace(/\b0(\d)/g, "$1").replace(/\s*a\s*/, " a ").trim();
// Hora de fin de una franja, en horas decimales ("12:00 a 13:30" → 13.5).
// Una hora suelta ("11:00") vence a esa misma hora.
export const finDeFranja = (f) => { const p = String(f || "").split(" a "); const [h, m] = (p[1] || p[0] || "").split(":").map(Number); return (h || 0) + (m || 0) / 60; };
// Hora suelta (retiro con hora elegida) o franja ("10:00 a 12:00").
export const esHoraExacta = (slot) => /^\d{1,2}:\d{2}$/.test(String(slot || "").trim());
// Para los mensajes: "a las 11" | "de 10 a 12".
export const horarioTxt = (slot) => (esHoraExacta(slot) ? `a las ${franjaCorta(slot)}` : `de ${franjaCorta(slot)}`);
