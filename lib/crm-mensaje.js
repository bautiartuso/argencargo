// lib/crm-mensaje.js — la voz de Bauti para los mensajes de seguimiento (26/11/2026). Sale de leer sus
// chats reales: sin tildes, sin signos de apertura, corto, "querido" solo a hombres, y una pregunta
// distinta según el grupo (al que importó se le pregunta por él y el negocio; al que cotizó, por lo
// que cotizó; al que nunca cotizó, bien suelto). El saludo y la idea se eligen con la persona como
// semilla, para que no salgan todos iguales. Funciones puras: las usa el análisis de la IA
// (lib/crm-analisis.js, que redacta con esto como guía) y Seguimiento cuando todavía no hay análisis.
export const SALUDO_H = ["Querido como va? todo bien?", "Hola querido, como andas?", "{n} querido, como va?", "Hola {n}, como andas? todo bien?", "{n} como va? todo bien?", "Hola {n}, como va?", "Querido como andas? todo bien?", "Hola {n} querido, como estas?", "Hola {n}, como estas? todo bien?", "Querido como vaa"];
export const SALUDO_M = ["Hola {n}, como andas? todo bien?", "{n} como va? todo bien?", "Hola {n}, como estas? todo bien?", "Hola {n}, como va?", "{n} como andas? todo bien?"];
export const SALUDO_N = ["Hola, como va? todo bien?", "Buenas, como va?", "Hola, como andas? todo bien?"];
export const IDEAS = {
  importo: ["volviste a importar algo?", "estas importando algo actualmente?", "como viene el negocio?", "estas trayendo algo ultimamente?", "andas con algo para traer?", "como vienen las ventas?", "seguis importando?", "como te fue con lo ultimo que trajiste? estas por traer algo mas?"],
  cotizo: ["vi que habias cotizado (producto), seguis con la idea de traerlo?", "al final pudiste avanzar con (producto)?", "que onda con (producto), seguis con ganas de traerlo?", "vi la coti de (producto), que te falta para avanzar?", "pudiste ver la coti de (producto)? cualquier cosa lo vemos", "vi que estuviste cotizando (producto), lo estas por traer?"],
  nunca: ["che que onda, estas con ganas de traer algo de China?", "venis importando actualmente o seria tu primera vez?", "tenes algo en mente para traer?", "que andas buscando traer?", "pudiste ver algo para importar?", "estas importando algo actualmente?"],
  lead: ["pudiste ver lo que hablamos?", "al final avanzaste con eso?", "te quedo alguna duda con lo que vimos?", "seguis con la idea de traerlo?", "que onda, pudiste avanzar?"],
};
export const CIERRES = ["", "", "", "cualquier cosa avisame", "lo que necesites avisame", "avisame y lo vemos"];
export const PRESENTACION = "Bauti de Argencargo por aca";
// La voz, en un párrafo, para cualquier texto que la IA escriba en nombre de Bautista por WhatsApp.
export const VOZ_BAUTI = `Cómo escribe Bautista por WhatsApp (copialo):
- Sin tildes ("como", "estas", "tenes", "certificacion"), sin signos de apertura (¿ ¡) y sin punto final. Casi sin comas. Minúscula, salvo la primera letra y los nombres propios.
- Corto y seco, frases cortas, un renglón por idea. Sin emojis.
- Palabras suyas: "querido" (solo a hombres), "che", "dale", "genial", "obvio", "coti", "impo", "avisame", "lo vemos", "cualquier cosa", "te comento".
- Nunca: "estimado", "te doy una mano", "quedo a disposicion", "cualquier duda te ayudo", "espero que estes bien", plural de empresa ("vimos", "queremos"), listas con viñetas, lenguaje de vendedor.`;
export const GRUPO = { importo: "importó y no volvió", cotizo: "cotizó y no importó", nunca: "se registró y nunca cotizó", lead: "escribió por WhatsApp y no se registró" };

const semilla = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export const elegir = (lista, s) => lista[semilla(s) % lista.length];
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// "Querido" solo cuando el nombre es de hombre sin dudas; ante la duda, el saludo con el nombre y listo.
const HOMBRES = new Set("juan jose luis carlos martin nicolas nico sebastian seba matias mati lucas tomas tomi agustin joaquin joaco ivan hernan cesar hector daniel gabriel david javier javi oscar victor miguel migue angel manuel manu samuel ezequiel eze nahuel nahue joel axel alan brian bryan kevin jonathan jonatan jony cristian christian fabian damian dami julian adrian esteban german ruben raul jorge enrique quique felipe vicente walter gaston franco bruno thiago tiago santino benjamin benja bautista bauti luca lucca facu fede maxi nacho lucho gus rodri santi guille gonza rami rober edu mauri octa rodo beto pato leo lean lauti juampi juanma juanjo rafa rolo uri tobi salva osva uli gera ema jere fabri marcos mateo simon ian igor elias isaias jeremias tobias matheus mathias diego pedro pablo sergio ricardo ricky roberto alberto eduardo fernando gustavo guido hugo ignacio leonardo leandro lautaro marcelo mariano mario mauricio maximo maximiliano norberto osvaldo patricio ramiro rodrigo rodolfo santiago federico francisco facundo emiliano emilio alejandro alfredo antonio armando arturo claudio dario dante emanuel fabricio gerardo gonzalo horacio julio lisandro lorenzo marco mauro nestor omar orlando rolando ulises valentino renzo alejo dylan dilan jairo yair edgar josue justino exequiel geronimo eugenio roman norman branco tom tommy andy alex".split(" "));
export function esHombre(nombre) {
  const k = sinTildes(nombre).split(/\s+/)[0];
  return !!k && HOMBRES.has(k);
}

// El saludo ya armado para esta persona. sexo: "h" | "m" | "n" (sin nombre o no es de persona).
export function saludoDe(clave, pila, sexo, vuelta = 0) {
  const s = `${clave}:${vuelta}`;
  if (!pila || sexo === "n") return elegir(SALUDO_N, s + "n");
  return elegir(sexo === "h" ? SALUDO_H : SALUDO_M, s + sexo).replace("{n}", pila);
}
export const ideaDe = (clave, grupo, vuelta = 0) => elegir(IDEAS[grupo] || IDEAS.nunca, `${clave}:${vuelta}i`);
export const cierreDe = (clave, vuelta = 0) => elegir(CIERRES, `${clave}:${vuelta}c`);

// Mensaje armado sin IA, para quien todavía no tiene análisis (el que se registró y nunca cotizó no
// se analiza: no hay nada para leer). producto = lo que cotizó en pocas palabras, si se sabe.
export function mensajeBase({ clave, grupo, pila, presentarse, producto, vuelta = 0 }) {
  const sexo = !pila ? "n" : esHombre(pila) ? "h" : "m";
  const saludo = saludoDe(clave, pila, sexo, vuelta);
  let idea = ideaDe(clave, grupo, vuelta);
  if (grupo === "lead") idea = "";
  else if (grupo === "cotizo") idea = `vi que habias cotizado${producto ? ` ${producto}` : ""}, seguis con la idea de importar?`;
  else if (/lo ultimo que trajiste/.test(idea)) idea = IDEAS.importo[0];
  const cierre = idea && grupo !== "importo" && !/avisame|lo vemos/.test(idea) ? cierreDe(clave, vuelta) : "";
  const arriba = presentarse ? `${saludo}${/[?!]$/.test(saludo) ? "" : ","} ${PRESENTACION}` : saludo;
  const abajo = [idea, cierre].filter(Boolean).join(" ");
  return [arriba, abajo].filter(Boolean).join("\n");
}

// Mensajes por motivo de la cola del vendedor (08/12/2026), para cuando el análisis todavía no
// escribió uno que sirva: recién entregado, cotización enviada o armada en el portal, y persona nueva
// (el guion del primer contacto: si ya importa o es la primera vez, y qué quiere traer).
export const IDEAS_COLA = {
  entrega: ["como llego todo?", "pudiste revisar lo que llego? estaba todo en orden?", "que tal llego la mercaderia?", "llego todo ok?"],
  coti_enviada: ["pudiste ver la coti{p}?", "que te parecio la coti{p}? cualquier cosa lo vemos", "viste la coti que te pase{p}? que te falta para avanzar?", "pudiste mirar la coti{p}? avisame y lo vemos"],
  coti_portal: ["vi que cotizaste{q}, estas para avanzar?", "vi la coti{p}, que te falta para avanzar?", "vi que estuviste cotizando{q}, lo estas por traer?"],
  nuevo: ["venis importando actualmente o seria tu primera vez?", "que mercaderia estas buscando traer?", "ya estuviste viendo algo para traer?", "seguis con la idea de importar?"],
  nuevo_chat: ["pudiste ver lo que hablamos?", "al final pudiste avanzar con eso?", "seguis con la idea de traerlo?", "te quedo alguna duda con lo que vimos?"],
};
export function mensajeCola({ clave, tipo, pila, producto, presentarse, vuelta = 0 }) {
  const sexo = !pila ? "n" : esHombre(pila) ? "h" : "m";
  const saludo = saludoDe(clave, pila, sexo, vuelta);
  const prod = sinTildes(producto);
  const idea = elegir(IDEAS_COLA[tipo] || IDEAS_COLA.nuevo, `${clave}:${vuelta}q`).replace("{p}", prod ? ` de ${prod}` : "").replace("{q}", prod ? ` ${prod}` : "");
  const arriba = presentarse ? `${saludo}${/[?!]$/.test(saludo) ? "" : ","} ${PRESENTACION}` : saludo;
  return [arriba, idea].filter(Boolean).join("\n");
}

// Primer mensaje desde el número de un vendedor (18/12/2026): la persona venía hablando con otro
// número (el de Bauti) y este chat es nuevo para ella. Va el saludo, quién le escribe, de dónde viene
// la charla ("estabas hablando con Bauti por…") y después lo que tocaba decirle hoy, sin su saludo.
// base = el mensaje que le tocaba (el de la IA o el armado); hablaba = hay charla previa con Bauti.
const ES_SALUDO = /^(hola|buenas|buen dia|querid[oa]|che)\b|como (va+|andas|estas|estan)\b|todo bien|de argencargo/i;
export function sinSaludo(texto) {
  const lineas = String(texto || "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lineas.length) return "";
  const partes = lineas[0].split(/(?<=[?!.])\s+/);
  while (partes.length && partes[0].length <= 60 && ES_SALUDO.test(partes[0])) partes.shift();
  const primera = partes.join(" ").trim();
  return [primera ? primera.charAt(0).toUpperCase() + primera.slice(1) : "", ...lineas.slice(1)].filter(Boolean).join("\n");
}
export function mensajePrimerContacto({ clave, pila, vendedor, hablaba, producto, coti, base, vuelta = 0 }) {
  const sexo = !pila ? "n" : esHombre(pila) ? "h" : "m";
  const saludo = saludoDe(clave, pila, sexo, vuelta);
  const prod = sinTildes(producto);
  const tema = coti ? `la coti${prod ? ` de ${prod}` : ""}` : prod ? `lo de ${prod}` : "tu importacion";
  const arriba = `${saludo}${/[?!]$/.test(saludo) ? "" : ","} ${vendedor || "te escribo"} de Argencargo por aca`;
  const puente = hablaba ? `Estabas hablando con Bauti por ${tema}, de ahora en mas sigo yo con vos` : "";
  return [arriba, puente, sinSaludo(base)].filter(Boolean).join("\n");
}
