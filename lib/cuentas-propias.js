// Cuentas propias (23/12/2026): además de la cuenta de la financiera, hay cuentas nuestras a las que un
// cliente puede transferir. La lista vive en la base (cs_settings.cuentas_propias, un array de textos:
// el titular tal como sale en el comprobante, un CBU/CVU o un alias), nunca en el código.
// Un cobro que entra ahí se registra como "cuenta propia": sin comisión, sin movimiento en la cuenta
// corriente de la financiera y sin reenviarle el comprobante.
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export const CUENTAS_PROPIAS_QUERY = "/cs_settings?key=eq.cuentas_propias&select=value&limit=1";

// `propias` es el value de cs_settings (o la respuesta entera de la consulta).
export function esCuentaPropia(destinatario, propias) {
  const lista = Array.isArray(propias) ? propias : [];
  const dest = norm(destinatario);
  if (!dest.trim() || !lista.length) return false;
  const digitos = dest.replace(/\D/g, "");
  return lista.some((x) => {
    const e = norm(x).trim();
    if (!e) return false;
    // CBU / CVU: los 22 números seguidos.
    if (/^\d{20,}$/.test(e.replace(/\s/g, ""))) return digitos.includes(e.replace(/\s/g, ""));
    // Titular o alias: tienen que estar todas las palabras (no alcanza con un nombre de pila).
    const palabras = e.split(/[^a-z0-9.]+/).filter((w) => w.length >= 3);
    return palabras.length > 0 && palabras.every((w) => dest.includes(w));
  });
}

// De la respuesta de la consulta a la lista.
export const listaCuentasPropias = (res) => {
  const v = Array.isArray(res?.body) ? res.body[0]?.value : null;
  return Array.isArray(v) ? v : [];
};
