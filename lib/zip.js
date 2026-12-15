// Armado de un .zip en el servidor sin dependencias (15/12/2026): lo usa el etiquetado LCL para
// entregar las etiquetas y la dirección de envío juntas. Formato ZIP clásico con compresión deflate.
import { deflateRawSync } from "zlib";

const TABLA = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = TABLA[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// archivos: [{ nombre, datos: Buffer | Uint8Array }] → Buffer del zip.
export function armarZip(archivos, fecha = new Date()) {
  const hora = (fecha.getHours() << 11) | (fecha.getMinutes() << 5) | (fecha.getSeconds() >> 1);
  const dia = ((fecha.getFullYear() - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate();
  const partes = [], central = [];
  let pos = 0;
  for (const a of archivos) {
    const nombre = Buffer.from(String(a.nombre).replace(/[\\/]+/g, "-"), "utf8");
    const datos = Buffer.from(a.datos);
    const comp = deflateRawSync(datos, { level: 9 });
    const usar = comp.length < datos.length ? comp : datos;
    const metodo = usar === comp ? 8 : 0;
    const crc = crc32(datos);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(metodo, 8);
    local.writeUInt16LE(hora, 10); local.writeUInt16LE(dia, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(usar.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(nombre.length, 26); local.writeUInt16LE(0, 28);
    const cab = Buffer.alloc(46);
    cab.writeUInt32LE(0x02014b50, 0); cab.writeUInt16LE(20, 4); cab.writeUInt16LE(20, 6); cab.writeUInt16LE(0x0800, 8); cab.writeUInt16LE(metodo, 10);
    cab.writeUInt16LE(hora, 12); cab.writeUInt16LE(dia, 14); cab.writeUInt32LE(crc, 16);
    cab.writeUInt32LE(usar.length, 20); cab.writeUInt32LE(datos.length, 24); cab.writeUInt16LE(nombre.length, 28);
    cab.writeUInt32LE(pos, 42);
    partes.push(local, nombre, usar);
    central.push(cab, nombre);
    pos += local.length + nombre.length + usar.length;
  }
  const dir = Buffer.concat(central);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(archivos.length, 8); fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(dir.length, 12); fin.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, fin]);
}
