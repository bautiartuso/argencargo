// Etiqueta de caja para los marítimos LCL/FCL (15/12/2026). Es la que el proveedor pega afuera de cada
// caja: código del cliente arriba, SKU, cantidad, medidas, peso, número de bulto («C/NO: 3 / 14», contando
// todos los de la operación, para controlar que estén todos), Made in China y el isotipo AC.
// «C/NO» (carton number) es como los proveedores chinos rotulan el número de bulto en sus propias cajas.
// Formato Zebra 100 × 150 mm, una etiqueta por hoja. Todo en negro pleno: la impresora térmica no
// imprime grises ni colores (por eso el isotipo va incrustado en negro y no se usa el azul de la marca).
// Sirve igual en el servidor y en el navegador: no lee archivos.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const MM = 72 / 25.4;
const ANCHO = 100, ALTO = 150;
const NEGRO = rgb(0, 0, 0);
// Isotipo AC en negro, 640 × 258 px.
const LOGO_B64 = "iVBORw0KGgoAAAANSUhEUgAAAoAAAAECAgMAAAATM47+AAAADFBMVEX///9CQkICAgIAAAAtxbLsAAAH5klEQVR42u2dvW4bRxDH72hIB1BAOsqADWx6FkrvNHwEFSaBSEV6GbD6CyDwEVKY/RURQC1NUcUVDoHo/AhX5AFU2M0BceqcEV5ImQpokdTN7M7Mrg0vYBWyePzvx292ZvbjggBeehfd9XI0uP8bfT7/0XnwSa3u1tKbf/rue34KUCX8uwKXj9sF7nR7GviUNziBkUaUrW3Xy6qqBD7kCiewidA33tJ6c3mIp+Q4gQrx6HTjGOllM0wv6D5OYIx4dLKp+V5UBUrfqIMTaFn31gTXfFvHyVaIC6u6t7ICqU8PJSHerzS6pIIQm+iThNhIH5aR2LzuO5k2KYEUxOFpYaJPDuJjI31YRiLjuj8ujfRhZ2JlasB2rs30YSFum3bOqaE+zpl4te67hh2MtTIYRlbrHp6ZNiAS4oZh3Z8WpgJlIA5NCdnssdFD/NRYnwzE4dRYn8xMbNGAmnGi6xM0ICvEJA0o4q2eWQhMBLzVqNBiEBuFnC8t9HGGnHd137VpQC3grX5vo2/MH3La2BgRiK0QkYDYBhEJiMNS+w1xZNWASIgbBhDb9TA/xKEVIliIFb7ulj2csHurB9pviEM7fZwhZ07Rw5o95FTaV4jH+EEhC/GQwsjwQ7ynvYU4pzAy/Hkj7TnEu9pziJ9ozyFua88h1rIQox/d0J5DvCcLcYSu+4EsxPiQM/YcYtuJGAtxjK175DvEyneIY98h1p5DbM0IEmKMUXtDwkjCHHIqWYjxIWdbFmK8t+oxxJqEkb+Y80aPbHs4ZfZWm98gtoT4me8Q668d4rHnEGtriCclr7eKhPgE8egbFxB/KPWoWu4uLnRVTmbzbfBFVo4+6Gq6WC2cLLaVj5zNxLusM/Gm7fuzgLmAIZ43/abDFc+Z9YGXH6qy2wkcFCjE1cCJPLCrMHseOCowK5O9cqUPZmUm753pg1mZfzruBEL0XR+60wfxZUbv3OkDuY/XDjsYYgZHfzrUBzGDY5cNCDGDLkcgxAxOnDYgwAz+7lRfvRkc5U711ZvBS7c9HMJSnGRf10WUQ5gZJO3hvQpR+iCBI9IePkBHTE3itAFhYmsMs9OptGeCXWnPpT2Te00Tiw7BCJ+wkB2CCn3ErHZQpPLxz2d9VyswcQxxQ5QRA4gjfxlJYf60iyTGat8pbyFeHrNSohDH+KWDNu2BYcK9FMCNq+4gXvbdaY1L9tYZxFd3N8k8XDqOIfYxE3n/rKRviT4WA8wHsWwereBb/5OHOHEg8LuvCuLON4i/QIj1lwfxqPIJYoURmAMzYR3ekHOrwFuIHwESYG+ZIb5+COJd+vtjyLzVMdBuUppLPMRtWYH4mTiWFaiwMzFolZNQ4DPsTNwQnrLR2+kiWYH4vFFTViA+b3QgG1qhQs6bxSf2s1JS4ArE9ffyfZrAWi9KwZlkxahV0JEVHpewqtBCPKrg7vSxWOiyAnG9wDGc/ZwB4kmFcKdfSglsYrr4ZqViU6HwedUzKRFoNqRil9g0Jr4UEmgccsYy2wEMVnCW5ZeH//a1uxWcZflRJsA3T/7WuAyXRAJRJ+j7CEecyt8yhrhWYN9RyAkOZXL5kHOIGr2JY4hrP5q6CTnhAofiWxXuOcmRSKbzxDw73ZCI6zBvqKj+RRqAvvSuvA5SoNvtlwA/KHUtMPZwPQAl0MmSD8pE/epYoPJ9ECrt+SBsas8HYeTlyi1KoOOt/A3teR8DvPF3np+GcHwgBxBwuT3SBFlg+aPj+Zkmt02ofD9XB0qbvPf74N88rzywyMtkswk0IJmlplF/NpDZz5Mb502MFeIu6uiYZ2ez80P+vMzGaRXaBZNycMidlxnb5SWq8rx7yJqXGdo+IatmeoC7+qFtvWULlT9eLBQtzIEeQC+q0NbbGs1ucxktLVdxd+/JKwqI+/aPwE6HEcHdRJqm5PYLEGMCU48NoBXBKyEVjcDf7Gt/RbAMhO0firuJIhqBF0wQ298D/NA8GlFcnkRkZzbWv0myNznmszOKZG8yEcaJbd0TktVcXAMUJAcMIjY7g/NW+zReOcbO4CDe7hJNueyMIjpg0OYS2CY6YKC47ExMdEqIiJIb41vb6nLNRJSk9CEn7Vwy5HCnA4p3f2zDkApisrmEC2IqStZG0QnZUT8iSvo2T83pcmTQ74gIr/qkMdVXNiObMAcFHeeK8KgfzSAcW4ybunXpmMHOkN7Xq+jtDCXEVIOwzwUx1SDMuSCmGoQJF8QBwWt81lAkhRh5hh/kcFFfuh0TG8IG9aXbitjO0EIc2L5cef17FPnN+VNaO9MmP3SvaO1MTH7oPiK1MzjLn0AEhlNKO9NguDlfUdqZiOHm/KggdLiecLz+Iia0M22OmzOeEtqZmOPmDAJMcj6IaTBJjWwWeBOl/XSXmniriC2KZ1R2Rmme62/sLY0JI4idxuEZkZ1he4fN44IksGOCmKIJc06IKZowYYU4AJzaBo0nFMQFbi/Tbmkl8DUrxLfl58LeEHK+iCoIr63tDB/Et2W/tBUYad6L6I4LSzvDCfFtJ59a2pm2Zr6IbiezszMx+0V0FgqHWEbMTk3tZxZ2pqEFbpM0V8gP8afSykpTO6OYIb4bh6eVNnO4fsC8AcLibXJhL5sZGcIuqticRNg5qiruVyhaltbRZLEr2ef7K8Nub7HDe61ky3+fl48F0cF9ZFkOl95tE60Po4v////8aND9Dz+QanbyueJkAAAAAElFTkSuQmCC";

export const logoAc = () => bytesDe(LOGO_B64);
const bytesDe = (b64) => (typeof Buffer !== "undefined" ? new Uint8Array(Buffer.from(b64, "base64")) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
// Helvetica estándar solo tiene Latin-1: lo que no entra (chino, emojis) se saca para que no rompa.
const limpio = (t) => String(t ?? "").normalize("NFC").replace(/[^\x20-\x7e\u00a1-\u00ff]/g, "").replace(/\s+/g, " ").trim();
const num = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return isFinite(n) && n > 0 ? n : 0; };
const corto = (n, dec = 1) => String(Number(Number(n).toFixed(dec)));

// Los productos del etiquetado, renglón por renglón (un producto puede venir en cajas de más de una medida),
// con qué números de bulto le tocan a cada renglón. De acá salen las etiquetas y la guía para el proveedor:
// así los números de una y otra coinciden siempre.
// productos: [{ sku, descripcion, zh, cajas: [{ n, qty, largo, ancho, alto, peso }] }]
export function gruposDe(productos) {
  const out = [];
  let hasta = 0;
  for (const p of productos || []) {
    for (const c of p.cajas || []) {
      const n = Math.min(2000, Math.max(0, Math.round(num(c.n))));
      if (!n) continue;
      const medidas = [c.largo, c.ancho, c.alto].map(num);
      out.push({
        sku: p.sku || "", descripcion: String(p.descripcion || ""), zh: String(p.zh || ""), n, desde: hasta + 1, hasta: hasta + n,
        qty: num(c.qty) ? `${corto(c.qty, 0)} pcs` : "",
        size: medidas.every((m) => m > 0) ? `${medidas.map((m) => corto(m)).join(" \u00d7 ")} cm` : "",
        weight: num(c.peso) ? `${corto(c.peso)} kg` : "",
      });
      hasta += n;
    }
  }
  return out;
}

// De los productos del etiquetado a una etiqueta por caja.
export function etiquetasDe(cliente, productos) {
  const grupos = gruposDe(productos);
  const total = grupos.length ? grupos[grupos.length - 1].hasta : 0;
  const out = [];
  for (const g of grupos) for (let i = g.desde; i <= g.hasta; i++) out.push({ cliente, sku: g.sku, qty: g.qty, size: g.size, weight: g.weight, box: `${i} / ${total}` });
  return out;
}

function dibujar(page, f, logo, e) {
  const y = (mm) => (ALTO - mm) * MM;
  const ajustar = (t, font, maxMm, max, min = 9) => Math.max(min, Math.min(max, (maxMm * MM) / (font.widthOfTextAtSize(t, 1) || 1)));
  const txt = (t, xMm, yMm, size, font) => { if (t) page.drawText(t, { x: xMm * MM, y: y(yMm), size, font, color: NEGRO }); };
  const centro = (t, yMm, size, font) => { if (t) page.drawText(t, { x: (ANCHO * MM - font.widthOfTextAtSize(t, size)) / 2, y: y(yMm), size, font, color: NEGRO }); };
  page.drawRectangle({ x: 4 * MM, y: 4 * MM, width: (ANCHO - 8) * MM, height: (ALTO - 8) * MM, borderColor: NEGRO, borderWidth: 1.4 });
  const cliente = limpio(e.cliente).toUpperCase();
  centro(cliente, 28, ajustar(cliente, f.b, 80, 54), f.b);
  page.drawLine({ start: { x: 8 * MM, y: y(35.5) }, end: { x: 92 * MM, y: y(35.5) }, thickness: 2.5, color: NEGRO });
  [["SKU:", e.sku], ["QTY:", e.qty], ["Size:", e.size], ["Weight:", e.weight], ["C/NO:", e.box]].forEach(([k, v], i) => {
    const valor = limpio(v);
    txt(k, 12, 50.5 + i * 12.2, 17, f.b);
    txt(valor, 42, 50.5 + i * 12.2, valor ? ajustar(valor, f.n, 49, 17) : 17, f.n);
  });
  centro("Made in China.", 115.5, 17, f.b);
  const w = 30, h = (w * logo.height) / logo.width;
  page.drawImage(logo, { x: ((ANCHO - w) / 2) * MM, y: y(123.5 + h), width: w * MM, height: h * MM });
}

// etiquetas: [{ cliente, sku, qty, size, weight, box }] → bytes del PDF, una hoja de 100 × 150 mm por etiqueta.
export async function etiquetasPdf(etiquetas, { titulo = "Outside labels" } = {}) {
  const doc = await PDFDocument.create();
  doc.setTitle(titulo); doc.setCreator("Argencargo");
  const f = { n: await doc.embedFont(StandardFonts.Helvetica), b: await doc.embedFont(StandardFonts.HelveticaBold) };
  const logo = await doc.embedPng(bytesDe(LOGO_B64));
  for (const e of etiquetas) dibujar(doc.addPage([ANCHO * MM, ALTO * MM]), f, logo, e);
  return doc.save();
}
