// Oficina de Argencargo: la dirección sale SOLO de acá (y de Ajustes → oficina, que la pisa).
// Mudanza (22/12/2026): de Virrey Loreto 2428, Belgrano, a Quesada 2678, Núñez. El lunes 21/12 todavía
// se retira en la anterior; desde el martes 22/12, todo en la nueva. Lo que depende del día de retiro
// (link, avisos, bot, reparto) pregunta por esa fecha; el resto ya muestra la nueva.
import { hoyAR } from "./fecha-ar";

export const OFICINA = { address: "Quesada 2678", barrio: "Núñez", locality: "Núñez, CABA", cp: "1429", lat: -34.55576, lng: -58.46595 };
export const OFICINA_ANTERIOR = { address: "Virrey Loreto 2428", barrio: "Belgrano", locality: "Belgrano, CABA", cp: "1426", lat: -34.5672, lng: -58.4484, hasta: "2026-12-21", anterior: true };
// Primer día en la oficina nueva.
export const OFICINA_DESDE = "2026-12-22";

const corto = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// ¿Ese día (YYYY-MM-DD; sin fecha = hoy) todavía se atiende en la oficina anterior?
export const esOficinaAnterior = (dia) => String(dia || hoyAR()).slice(0, 10) <= OFICINA_ANTERIOR.hasta;
export const oficinaEn = (dia) => (esOficinaAnterior(dia) ? OFICINA_ANTERIOR : OFICINA);

// Mientras dura la mudanza: los datos para avisar las dos direcciones. Pasado el último día, null.
export function mudanza() {
  if (hoyAR() > OFICINA_ANTERIOR.hasta) return null;
  return {
    hasta: OFICINA_ANTERIOR.hasta, hasta_txt: `lunes ${corto(OFICINA_ANTERIOR.hasta)}`, desde_txt: `martes ${corto(OFICINA_DESDE)}`,
    anterior: { address: OFICINA_ANTERIOR.address, locality: OFICINA_ANTERIOR.locality, barrio: OFICINA_ANTERIOR.barrio },
    nueva: { address: OFICINA.address, locality: OFICINA.locality, barrio: OFICINA.barrio },
  };
}

// La dirección para un aviso que todavía no tiene día de retiro ("lista para retirar en …").
export function oficinaTxt() {
  const m = mudanza();
  const nueva = `${OFICINA.address}, ${OFICINA.barrio}`;
  return m ? `${nueva} (solo el ${m.hasta_txt} todavía en ${OFICINA_ANTERIOR.address}, ${OFICINA_ANTERIOR.barrio})` : nueva;
}
