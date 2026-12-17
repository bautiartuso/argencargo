// /api/reparto/[token] — app de los repartidores (13/11/2026). El token es el link personal de cada uno.
// GET  → lo que hay para cargar (envíos a domicilio coordinados de Argencargo y MyBox), su viaje abierto
//        con la ruta ordenada y la plata (lo que tiene para rendir y lo que se le debe por kilómetro).
// POST → { accion }: cargar · quitar · mover · ordenar · entregar · no_entregado · terminar.
// Al entregar se marca la operación como entregada en su sistema y queda una nota con lo que cobró; el
// cobro lo registra la oficina (no se toca la plata de la operación desde acá). Los repartidores de
// prueba ven entregas ya hechas y no escriben nada en las operaciones.
// Retiros (11/12/2026): paradas con base "retiro" que no son una operación (ir a buscar cajas y/o dejar
// plata). Al confirmarlo se guarda cuántas cajas trajo y si dejó la plata; no se toca ninguna operación.
// Desde el 15/12/2026 la oficina también puede armarle el viaje a un repartidor (Admin → Reparto): le
// aparece directo en la ruta, igual que si lo hubiera cargado él.
import { ac, hayMyBox, cargarEnvios, ubicar, origenOficina, pagoViaje, claveEnvio, viajeAbierto, replanificar, subirAlViaje, marcarEnReparto } from "../../../../lib/reparto";
import { hoyAR } from "../../../../lib/fecha-ar";
import { enviarPush, hayPush } from "../../../../lib/push-web";
import { MOTIVOS, alDia, resolverParada, terminarViaje } from "../../../../lib/reparto-entrega";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
// Las dos bases están en San Pablo: corriendo ahí, cada consulta tarda milésimas en vez de cruzar a
// Estados Unidos y volver (eran más de veinte por acción, una atrás de la otra).
// Región: San Pablo, al lado de las dos bases. Se fija en vercel.json (functions → app/api/reparto/**).

const filas = (r) => (Array.isArray(r?.body) ? r.body : []);
const json = (o, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });

async function repartidorDe(token) {
  if (!/^[a-f0-9]{16,64}$/.test(String(token || ""))) return null;
  return filas(await ac(`/repartidores?token=eq.${token}&activo=eq.true&select=*&limit=1`))[0] || null;
}

const sumaRendir = (paradas) => {
  const t = { USD: 0, ARS: 0 };
  for (const p of paradas) if (!p.rendido_at) for (const c of p.cobros || []) if (c.metodo === "efectivo") t[c.moneda === "ARS" ? "ARS" : "USD"] += Number(c.monto || 0);
  return t;
};

// Todo lo que muestra la app. Las lecturas que no dependen una de otra salen juntas.
async function estado(rep) {
  const [viaje, envios, cargadas, viejos, oficina] = await Promise.all([
    viajeAbierto(rep).then(async (v) => { await alDia(v, rep); return v; }),
    cargarEnvios(rep.prueba ? "prueba" : "pendientes"),
    ac(`/reparto_paradas?estado=eq.cargado&select=base,operation_id`),
    ac(`/reparto_viajes?repartidor_id=eq.${rep.id}&estado=eq.terminado&select=id,fecha,km,km_manual,tarifa_km_ars,pago_ars,pago_manual_ars,pagado_at,reparto_paradas(base,estado,cobros,rendido_at)&order=terminado_at.desc&limit=30`),
    origenOficina(),
  ]);
  const enAuto = new Set(filas(cargadas).map((p) => `${p.base}:${p.operation_id}`));
  // En prueba, lo que ya pasó por el viaje abierto no vuelve a ofrecerse.
  if (rep.prueba) for (const p of viaje?.paradas || []) enAuto.add(`${p.base}:${p.operation_id}`);
  const sinCargar = envios.filter((e) => !enAuto.has(claveEnvio(e)));
  // Se ubican en el mapa y, a la vez, se buscan los intentos anteriores que no se pudieron entregar.
  const [pendientes, intentos] = await Promise.all([
    ubicar(sinCargar),
    sinCargar.length && !rep.prueba ? ac(`/reparto_paradas?estado=eq.no_entregado&operation_id=in.(${sinCargar.map((e) => e.id).join(",")})&select=operation_id,motivo,resuelto_at&order=resuelto_at.desc`) : null,
  ]);
  const fall = filas(intentos);
  for (const e of pendientes) { const f = fall.find((x) => x.operation_id === e.id); if (f) e.intento = { motivo: MOTIVOS[f.motivo] || f.motivo, fecha: f.resuelto_at }; }
  const terminados = filas(viejos);
  const rendir = sumaRendir([...(viaje?.paradas || []), ...terminados.flatMap((v) => v.reparto_paradas || [])]);
  return {
    ok: true,
    hoy: hoyAR(),
    repartidor: { nombre: rep.nombre, tarifa_km_ars: Number(rep.tarifa_km_ars || 0), prueba: !!rep.prueba },
    oficina,
    mybox: hayMyBox(),
    pendientes,
    viaje: viaje ? { id: viaje.id, fecha: viaje.fecha, ruta: viaje.ruta || null, paradas: viaje.paradas.map((p) => ({ id: p.id, base: p.base, codigo: p.operation_code, orden: p.orden, estado: p.estado, lat: p.lat, lng: p.lng, datos: p.datos, cobros: p.cobros, pagos: p.pagos, cajas: p.cajas, motivo: p.motivo, resuelto_at: p.resuelto_at, foto: !!p.foto_path, cambio: !!p.cambio })) } : null,
    plata: {
      rendir,
      viajes: terminados.map((v) => {
        const km = Number(v.km_manual ?? v.km ?? 0);
        return { id: v.id, fecha: v.fecha, km, pago: pagoViaje(v), pagado: !!v.pagado_at, entregas: (v.reparto_paradas || []).filter((p) => p.estado === "entregado" && p.base !== "retiro").length, retiros: (v.reparto_paradas || []).filter((p) => p.estado === "entregado" && p.base === "retiro").length };
      }),
    },
  };
}

export async function GET(_req, { params }) {
  const rep = await repartidorDe(params.token);
  if (!rep) return json({ error: "link_invalido" }, 404);
  return json(await estado(rep));
}

export async function POST(req, { params }) {
  const rep = await repartidorDe(params.token);
  if (!rep) return json({ error: "link_invalido" }, 404);
  const b = await req.json().catch(() => ({}));
  const error = (msg, st = 400) => json({ error: msg }, st);
  let viaje = await viajeAbierto(rep);
  const parada = () => viaje?.paradas.find((p) => p.id === b.parada_id && p.estado === "cargado");

  if (b.accion === "push") {
    // Este teléfono quiere recibir los avisos. Se confirma con una notificación de bienvenida.
    const sub = b.subscription || {};
    if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return error("Suscripción inválida");
    const fila = { repartidor_id: rep.id, endpoint: String(sub.endpoint).slice(0, 1000), p256dh: sub.keys.p256dh, auth: sub.keys.auth };
    await ac("/reparto_push?on_conflict=endpoint", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) });
    if (hayPush()) await enviarPush(fila, { title: "Reparto", body: `Listo, ${rep.nombre}: te va a llegar un aviso cuando haya envíos para el día.`, url: `/reparto/${rep.token}`, tag: "alta" });
    return json({ ok: true });
  }

  if (b.accion === "cargar") {
    const pedidos = (Array.isArray(b.items) ? b.items : []).map((i) => `${i.base}:${i.id}`);
    if (!pedidos.length) return error("Elegí qué cargaste");
    const envios = (await cargarEnvios(rep.prueba ? "prueba" : "pendientes")).filter((e) => pedidos.includes(claveEnvio(e)));
    if (!envios.length) return error("Esos envíos ya no están para repartir");
    const r = await subirAlViaje(rep, viaje, envios);
    if (r.fallo) return error("No se pudo abrir el viaje", 500);
    if (!r.viaje) return error("Ya los tiene otro repartidor", 409);
    const ocupados = r.ocupados;
    return json({ ...(await estado(rep)), aviso: ocupados ? `${ocupados} ya ${ocupados === 1 ? "lo" : "los"} tiene otro repartidor` : null });
  }

  if (!viaje) return error("No tenés un viaje abierto");

  if (b.accion === "quitar") {
    const p = parada();
    if (!p) return error("Esa parada ya no está");
    await ac(`/reparto_paradas?id=eq.${p.id}`, { method: "DELETE" });
    viaje.paradas = viaje.paradas.filter((x) => x.id !== p.id);
    if (!viaje.paradas.length) await ac(`/reparto_viajes?id=eq.${viaje.id}`, { method: "DELETE" });
    else await replanificar(viaje, { reordenar: true });
    if (!rep.prueba) await marcarEnReparto();
    return json(await estado(rep));
  }

  if (b.accion === "mover") {
    const faltan = viaje.paradas.filter((p) => p.estado === "cargado");
    const i = faltan.findIndex((p) => p.id === b.parada_id), j = i + (b.hacia === "arriba" ? -1 : 1);
    if (i < 0 || j < 0 || j >= faltan.length) return json(await estado(rep));
    [faltan[i], faltan[j]] = [faltan[j], faltan[i]];
    viaje.paradas = [...viaje.paradas.filter((p) => p.estado !== "cargado"), ...faltan];
    faltan.forEach((p) => { p.orden = -1; }); // fuerza a renumerar
    await replanificar(viaje, { reordenar: false });
    return json(await estado(rep));
  }

  if (b.accion === "reordenar") {
    // Orden armado a mano arrastrando las paradas.
    const faltan = viaje.paradas.filter((p) => p.estado === "cargado");
    const ids = Array.isArray(b.ids) ? b.ids : [];
    if (ids.length !== faltan.length || !faltan.every((p) => ids.includes(p.id))) return json(await estado(rep));
    const nuevas = ids.map((id) => faltan.find((p) => p.id === id));
    nuevas.forEach((p) => { p.orden = -1; });
    viaje.paradas = [...viaje.paradas.filter((p) => p.estado !== "cargado"), ...nuevas];
    await replanificar(viaje, { reordenar: false });
    return json(await estado(rep));
  }

  if (b.accion === "ordenar") {
    await replanificar(viaje, { reordenar: true });
    return json(await estado(rep));
  }

  if (b.accion === "entregar" || b.accion === "no_entregado") {
    const p = parada();
    if (!p) return error("Esa parada ya no está");
    const r = await resolverParada({ viaje, rep, p, entregado: b.accion === "entregar", b });
    if (r.error) return error(r.error, r.status || 400);
    return json(await estado(rep));
  }

  if (b.accion === "terminar") {
    const r = await terminarViaje(viaje, rep);
    if (r.error) return error(r.faltan === 1 ? "Te queda 1 parada sin resolver" : `Te quedan ${r.faltan} paradas sin resolver`);
    return json({ ...(await estado(rep)), cierre: { km: r.km, pago: r.pago } });
  }

  return error("Acción desconocida");
}
