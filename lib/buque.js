// Buque del contenedor (08/12/2026): utilidades compartidas por el admin y el portal del cliente.
// El mapa en vivo es el embebible gratuito de VesselFinder, que ubica el buque por su número IMO.

// IMO: 7 dígitos, el último es verificador (d1×7 + d2×6 + … + d6×2, último dígito de la suma).
export const imoValido = (s) => {
  const t = String(s || "");
  if (!/^\d{7}$/.test(t)) return false;
  let suma = 0;
  for (let i = 0; i < 6; i++) suma += Number(t[i]) * (7 - i);
  return suma % 10 === Number(t[6]);
};
// Saca el IMO de lo que se pegue: el número suelto o un link que lo traiga. El MMSI (9 dígitos) no se confunde.
export const leerImo = (txt) => {
  const grupos = String(txt || "").match(/(?<!\d)\d{7}(?!\d)/g) || [];
  return grupos.find(imoValido) || null;
};
// "KOTA EMBUN 008W" → "KOTA EMBUN": el número de viaje no es parte del nombre.
export const nombreBuque = (s) => String(s || "").trim().replace(/\s+[A-Z]{0,3}\d{2,}[A-Z]{0,2}$/i, "").trim();

export const urlMapaBuque = (imo, zoom = 5) => `https://www.vesselfinder.com/aismap?zoom=${zoom}&lat=undefined&lon=undefined&width=100%25&height=600&names=true&imo=${imo}&track=true&fleet=false&fleet_name=false&clicktoact=false&store_pos=false&ra=${encodeURIComponent(typeof window !== "undefined" ? window.location.origin : "")}`;
