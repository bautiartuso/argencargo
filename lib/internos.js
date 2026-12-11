// Impuestos internos (11/12/2026): impuesto nacional que la Aduana cobra al importar ciertos
// electrónicos (celulares, monitores, televisores, audio y video, microondas, aires). En la DSI es
// el concepto 417 y en la factura del courier "Imp.Int.". El producto guarda la tasa NOMINAL
// (internos_rate: 19, 9,5…) y la cuenta es base × 1,30 × t/(1−t), donde base = valor en aduana +
// derechos + estadística (la misma base del IVA). Con 19 % da 30,5 % de la base; con 9,5 %, 13,65 %.
// No es IVA y el IVA no se calcula encima. Verificado al centavo contra dos DSI reales.
// La Aduana liquida el 19 % con la tasa efectiva de tabla (23,46 %) y no con 19/81 exacto: en la DSI de
// los grabadores da 526,94 y no 526,87. El 9,5 % sí lo liquida exacto (98,09).
const EFECTIVA_DE_TABLA = { 19: 0.2346 };
export const tasaInternos = (pct) => { const p = Number(pct || 0), t = p / 100; if (!(t > 0 && t < 1)) return 0; return 1.3 * (EFECTIVA_DE_TABLA[p] ?? t / (1 - t)); };
// Texto único de la explicación (el "?" al lado del concepto), para que diga lo mismo en todos lados.
export const INTERNOS_QUE_ES = "Impuesto nacional que la Aduana cobra al importar ciertos electrónicos: celulares, monitores, televisores, equipos de audio y video, microondas y aires acondicionados. Depende de la posición arancelaria del producto. Se calcula sobre el valor en aduana más derechos y tasa de estadística, aumentado un 30 %: con la tasa del 19 % equivale a un 30,5 % de esa base y con la del 9,5 % a un 13,65 %. No es IVA: un responsable inscripto no lo toma como crédito fiscal de IVA.";
