// /api/reparto/admin — lado de la oficina de la app de reparto (13/11/2026). Entra el admin y, desde el
// 17/12/2026, también el empleado y los usuarios del panel de MyBox (lib/auth-mybox).
// GET  → repartidores, viajes de los últimos 60 días con sus paradas y lo que falta cargar en algún auto.
// POST → { accion }: repartidor (alta/edición) · tarifa (solo el valor por km) · borrar_repartidor ·
//        link (link nuevo) · km (corregir kilómetros) · pagado (viaje pagado sí/no) ·
//        rendido (la plata del viaje ya se rindió; reintenta anotar los cobros que faltaban) · borrar_viaje ·
//        retiro (alta/corrección de un retiro: ir a buscar cajas y/o dejar plata) · borrar_retiro ·
//        asignar (armarle el viaje a un repartidor con envíos o retiros: le aparecen directo en la ruta) ·
//        sacar (sacar una parada sin entregar de un viaje abierto: vuelve a Para repartir) ·
//        entregar / no_entregado (la oficina resuelve una parada por el repartidor) · mover (subir o bajar
//        una parada en la ruta) · pasar (darle la parada a otro repartidor) · terminar (cerrar el viaje).
import { usuarioConRol } from "../../../../lib/auth-server";
import { esPaseMyBox, usuarioMyBox } from "../../../../lib/auth-mybox";
import { ac, hayMyBox, cargarEnvios, nuevoToken, linkFoto, pagoViaje, claveEnvio, ubicar, origenOficina, viajeAbierto, replanificar, subirAlViaje, marcarEnReparto } from "../../../../lib/reparto";
import { enviarPush, hayPush } from "../../../../lib/push-web";
import { hoyAR } from "../../../../lib/fecha-ar";
import { anotarCobro, anotarCostoViaje, quitarCostoViaje } from "../../../../lib/reparto-plata";
import { cerrarEntregadas } from "../../../../lib/autocierre";
import { resolverParada, terminarViaje } from "../../../../lib/reparto-entrega";
import { waitUntil } from "@vercel/functions";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const filas = (r) => (Array.isArray(r?.body) ? r.body : []);
const json = (o, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });
const num = (v) => Number(String(v ?? "").replace(/\./g, "").replace(",", ".")) || 0;
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
// "9", "930", "9:30", "14.30" → "09:00", "09:30", "14:30". Vacío → "". Si no se entiende → null.
const horaDe = (t) => {
  const s = String(t || "").trim();
  if (!s) return "";
  const m = s.match(/^(\d{1,2})(?:[:.h ]?(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2] || 0);
  return h > 23 || mi > 59 ? null : `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
};
const esId = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ""));

// Aviso al teléfono del repartidor al que la oficina le acaba de armar (o agrandar) el viaje.
async function avisarViaje(rep, envios, eraNuevo) {
  if (!hayPush()) return;
  const subs = filas(await ac(`/reparto_push?repartidor_id=eq.${rep.id}&select=id,endpoint,p256dh,auth`));
  if (!subs.length) return;
  const r = envios.filter((e) => e.base === "retiro").length, n = envios.length - r;
  const que = [n ? `${n} ${n === 1 ? "envío" : "envíos"}` : "", r ? `${r} ${r === 1 ? "retiro" : "retiros"}` : ""].filter(Boolean).join(" y ");
  const body = eraNuevo ? `Hola ${rep.nombre}, la oficina te armó un viaje con ${que}. Entrá para ver la ruta.` : `Hola ${rep.nombre}, la oficina le sumó ${que} a tu viaje. Entrá para ver la ruta.`;
  for (const s of subs) {
    const st = await enviarPush(s, { title: "Reparto", body, url: `/reparto/${rep.token}`, tag: "viaje" });
    if (st === 404 || st === 410) await ac(`/reparto_push?id=eq.${s.id}`, { method: "DELETE" });
  }
}

async function panel() {
  const desde = new Date(Date.now() - 60 * 86400e3).toISOString().slice(0, 10);
  const [reps, viajes, envios, cargadas, rets, oficina] = await Promise.all([
    ac("/repartidores?select=*&order=activo.desc,nombre.asc"),
    ac(`/reparto_viajes?fecha=gte.${desde}&select=id,repartidor_id,fecha,estado,km,km_manual,tarifa_km_ars,pago_ars,pago_manual_ars,pagado_at,pago_metodo,terminado_at,created_at,metros:ruta->metros,reparto_paradas(id,base,operation_id,operation_code,orden,estado,datos,lat,lng,cobros,motivo,nota,resuelto_at,rendido_at,foto_path,anotado,costo,pagos,cajas)&order=created_at.desc&limit=200`),
    cargarEnvios("pendientes"),
    ac("/reparto_paradas?estado=eq.cargado&select=base,operation_id"),
    ac("/reparto_retiros?estado=eq.pendiente&select=id,nombre,direccion,localidad,telefono,dia,franja,bultos,llevar_usd,llevar_ars,notas"),
    origenOficina(),
  ]);
  const enAuto = new Set(filas(cargadas).map((p) => `${p.base}:${p.operation_id}`));
  const retiro = Object.fromEntries(filas(rets).map((r) => [r.id, r]));
  // Dónde cae cada envío en el mapa: acá solo lo ya buscado (rápido). Lo que falta ubicar se busca
  // después de responder y aparece en la próxima actualización de la pantalla.
  const sinCargar = envios.filter((e) => !enAuto.has(claveEnvio(e)));
  await ubicar(sinCargar, 0);
  const faltaUbicar = sinCargar.some((e) => e.lat == null && /\d/.test(e.calle || ""));
  if (faltaUbicar) waitUntil(ubicar(sinCargar.map((e) => ({ ...e })), 8).catch(() => {}));
  return {
    ok: true,
    mybox: hayMyBox(),
    repartidores: filas(reps),
    viajes: filas(viajes).map((v) => {
      const km = Number(v.km_manual ?? v.km ?? 0);
      // km_ruta: lo que mide por calles la ruta armada (viaje abierto), sin la vuelta.
      return { ...v, metros: undefined, km_ruta: v.metros ? Math.round(Number(v.metros) / 100) / 10 : null, km_final: km, pago_final: pagoViaje(v), paradas: (v.reparto_paradas || []).sort((a, b) => a.orden - b.orden), reparto_paradas: undefined };
    }),
    oficina,
    falta_ubicar: faltaUbicar,
    sin_cargar: sinCargar.map((e) => ({
      base: e.base, id: e.id, codigo: e.codigo, cliente: e.cliente, calle: e.calle, localidad: e.localidad, zona: e.zona || null, dia: e.dia, franja: e.franja,
      bultos: e.bultos, kg: e.kg, saldo: e.saldo, pagado: e.pagado, lat: e.lat, lng: e.lng,
      ...(e.base === "retiro" ? { llevar: e.llevar, retiro: retiro[e.id] || null } : {}),
    })),
  };
}

// Una parada sin resolver de un viaje abierto, con su viaje entero y su repartidor.
async function deParada(id) {
  if (!esId(id)) return {};
  const fila = filas(await ac(`/reparto_paradas?id=eq.${id}&estado=eq.cargado&select=id,reparto_viajes(estado,repartidor_id)`))[0];
  if (!fila || fila.reparto_viajes?.estado !== "abierto") return {};
  const rep = filas(await ac(`/repartidores?id=eq.${fila.reparto_viajes.repartidor_id}&select=*`))[0];
  if (!rep) return {};
  const viaje = await viajeAbierto(rep);
  const p = viaje?.paradas.find((x) => x.id === id && x.estado === "cargado");
  return p ? { rep, viaje, p } : {};
}

// Quién puede entrar: admin o empleado de Argencargo, o un usuario del panel de MyBox.
const deLaOficina = (req) => (esPaseMyBox(req) ? usuarioMyBox(req) : usuarioConRol(req, ["admin", "empleado"]));

export async function GET(req) {
  if (!(await deLaOficina(req))) return json({ error: "No autorizado" }, 401);
  return json(await panel());
}

export async function POST(req) {
  if (!(await deLaOficina(req))) return json({ error: "No autorizado" }, 401);
  const b = await req.json().catch(() => ({}));
  const error = (msg, st = 400) => json({ error: msg }, st);
  const ahora = new Date().toISOString();

  if (b.accion === "repartidor") {
    const nombre = String(b.nombre || "").trim().slice(0, 60);
    if (!nombre) return error("Falta el nombre");
    const datos = { nombre, telefono: String(b.telefono || "").trim().slice(0, 40) || null, tarifa_km_ars: Math.max(0, num(b.tarifa_km_ars)), cuenta_vuelta: !!b.cuenta_vuelta, activo: b.activo !== false, prueba: !!b.prueba };
    const r = b.id
      ? await ac(`/repartidores?id=eq.${b.id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(datos) })
      : await ac("/repartidores", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ ...datos, token: nuevoToken() }) });
    if (!filas(r)[0]) return error("No se pudo guardar", 500);
  } else if (b.accion === "tarifa") {
    // Solo el valor por kilómetro (se cambia en el lugar, sin abrir la ficha). Vale para los viajes
    // que terminen de acá en más: cada viaje guarda la tarifa con la que se cerró.
    if (!esId(b.id)) return error("Falta el repartidor");
    const r = await ac(`/repartidores?id=eq.${b.id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ tarifa_km_ars: Math.max(0, num(b.tarifa_km_ars)) }) });
    if (!filas(r)[0]) return error("No se pudo guardar", 500);
  } else if (b.accion === "borrar_repartidor") {
    // Se borra uno de prueba, o uno real que todavía no entregó nada. Con entregas hechas hay plata
    // anotada en las operaciones: ese se desactiva, no se borra.
    if (!esId(b.id)) return error("Falta el repartidor");
    const rep = filas(await ac(`/repartidores?id=eq.${b.id}&select=id,prueba,reparto_viajes(id,reparto_paradas(estado))`))[0];
    if (!rep) return error("Ese repartidor no existe", 404);
    if (!rep.prueba && (rep.reparto_viajes || []).some((v) => (v.reparto_paradas || []).some((p) => p.estado === "entregado"))) return error("Ya hizo entregas: desactivalo en vez de borrarlo");
    await ac(`/repartidores?id=eq.${rep.id}`, { method: "DELETE" });
  } else if (b.accion === "link") {
    await ac(`/repartidores?id=eq.${b.id}`, { method: "PATCH", body: JSON.stringify({ token: nuevoToken() }) });
  } else if (b.accion === "km") {
    const km = b.km === "" || b.km == null ? null : Math.max(0, Math.round(num(b.km) * 10) / 10);
    await ac(`/reparto_viajes?id=eq.${b.viaje_id}&estado=eq.terminado`, { method: "PATCH", body: JSON.stringify({ km_manual: km }) });
  } else if (b.accion === "monto") {
    // Monto del viaje puesto a mano (se paga por viaje, no por km). Vacío = vuelve a km × tarifa.
    // Con el viaje ya pagado no se toca: primero se deshace el pago.
    if (!esId(b.viaje_id)) return error("Falta el viaje");
    const monto = b.monto === "" || b.monto == null ? null : Math.max(0, Math.round(num(b.monto)));
    const r = await ac(`/reparto_viajes?id=eq.${b.viaje_id}&estado=eq.terminado&pagado_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ pago_manual_ars: monto }) });
    if (!filas(r).length) return error("Ese viaje ya está pagado: deshacé el pago para cambiar el monto");
  } else if (b.accion === "pagado") {
    // Pagar el viaje: el importe se reparte como flete local entre las operaciones que llevó (cada una en
    // su sistema). Marcarlo como no pagado deshace esos costos. Los viajes de prueba no anotan nada.
    const v = filas(await ac(`/reparto_viajes?id=eq.${b.viaje_id}&estado=eq.terminado&select=id,km,km_manual,tarifa_km_ars,pago_ars,pago_manual_ars,pagado_at,repartidores(nombre,prueba),reparto_paradas(id,base,operation_id,operation_code,costo,lat,lng)`))[0];
    if (!v) return error("Ese viaje no existe", 404);
    const paradas = v.reparto_paradas || [];
    // El flete local se anota en las operaciones: los retiros no tienen dónde anotarlo, así que el viaje
    // entero se reparte entre las entregas. Un viaje de solo retiros se paga sin anotar costo en ninguna.
    const deOps = paradas.filter((p) => p.base !== "retiro");
    let aviso = null;
    if (b.si && !v.pagado_at) {
      const metodo = b.metodo === "transferencia" ? "transferencia" : "efectivo";
      const pago = pagoViaje(v);
      if (!v.repartidores?.prueba && pago > 0 && deOps.length) {
        let hecho;
        try { hecho = await anotarCostoViaje({ paradas: deOps, pagoArs: pago, metodo, quien: v.repartidores?.nombre || "repartidor" }); } catch (e) { return error(e.message, 502); }
        await Promise.all(hecho.map((h) => ac(`/reparto_paradas?id=eq.${h.parada_id}`, { method: "PATCH", body: JSON.stringify({ costo: h.costo }) })));
      } else if (!v.repartidores?.prueba && pago > 0 && paradas.length) aviso = "Pagado. Fue un viaje de solo retiros: el costo no quedó anotado en ninguna operación.";
      await ac(`/reparto_viajes?id=eq.${v.id}`, { method: "PATCH", body: JSON.stringify({ pagado_at: ahora, pago_metodo: metodo }) });
    } else if (!b.si && v.pagado_at) {
      await quitarCostoViaje(paradas);
      await ac(`/reparto_paradas?viaje_id=eq.${v.id}`, { method: "PATCH", body: JSON.stringify({ costo: null }) });
      await ac(`/reparto_viajes?id=eq.${v.id}`, { method: "PATCH", body: JSON.stringify({ pagado_at: null, pago_metodo: null }) });
    }
    if (aviso) return json({ ...(await panel()), aviso });
  } else if (b.accion === "anotar") {
    // Reintenta anotar un cobro que no se pudo anotar, o lo da por cargado a mano.
    const p = filas(await ac(`/reparto_paradas?id=eq.${b.parada_id}&select=id,base,operation_id,cobros,anotado,reparto_viajes(repartidores(nombre,prueba))`))[0];
    if (!p || p.anotado?.ok || p.base === "retiro") return json(await panel());
    const r = b.a_mano ? { ok: true, a_mano: true } : p.reparto_viajes?.repartidores?.prueba ? null : await anotarCobro({ base: p.base, opId: p.operation_id, cobros: p.cobros, quien: p.reparto_viajes?.repartidores?.nombre || "repartidor" });
    if (r) await ac(`/reparto_paradas?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ anotado: r }) });
    if (r && !r.ok) return json({ ...(await panel()), aviso: r.motivo });
    // Entregada y cobrada completa: se cierra en el momento (MyBox ya la cierra al anotar el cobro).
    if (r?.ok && !r.a_mano && p.base === "argencargo") waitUntil(cerrarEntregadas({ soloId: p.operation_id }).catch((e) => console.error("[reparto] cierre", e)));
  } else if (b.accion === "foto") {
    const p = filas(await ac(`/reparto_paradas?id=eq.${b.parada_id}&select=foto_path`))[0];
    const url = p?.foto_path ? await linkFoto(p.foto_path) : null;
    return url ? json({ ok: true, url }) : error("Esa entrega no tiene foto", 404);
  } else if (b.accion === "rendido") {
    // Por viaje, o todo lo que tiene encima un repartidor ("me lo entregó").
    let filtro = `viaje_id=eq.${b.viaje_id}`;
    if (b.repartidor_id) {
      const ids = filas(await ac(`/reparto_viajes?repartidor_id=eq.${b.repartidor_id}&select=id`)).map((v) => v.id);
      if (!ids.length) return json(await panel());
      filtro = `viaje_id=in.(${ids.join(",")})&rendido_at=is.null`;
    }
    // Al rendir (14/12/2026), lo que cobró y no había quedado anotado en la operación se vuelve a intentar:
    // la plata ya está en la oficina. Se leen antes de marcar, porque el filtro mira lo que falta rendir.
    const sinAnotar = b.si === false ? [] : filas(await ac(`/reparto_paradas?${filtro}&cobros=not.is.null&base=neq.retiro&select=id,base,operation_id,operation_code,cobros,anotado,reparto_viajes(repartidores(nombre,prueba))`)).filter((p) => !p.anotado?.ok && !p.reparto_viajes?.repartidores?.prueba);
    await ac(`/reparto_paradas?${filtro}&cobros=not.is.null`, { method: "PATCH", body: JSON.stringify({ rendido_at: b.si === false ? null : ahora }) });
    const fallas = [];
    for (const p of sinAnotar) {
      const r = await anotarCobro({ base: p.base, opId: p.operation_id, cobros: p.cobros, quien: p.reparto_viajes?.repartidores?.nombre || "repartidor" });
      if (!r) continue;
      await ac(`/reparto_paradas?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ anotado: r }) });
      if (!r.ok) fallas.push(`${p.operation_code}: ${r.motivo}`);
      else if (p.base === "argencargo") waitUntil(cerrarEntregadas({ soloId: p.operation_id }).catch((e) => console.error("[reparto] cierre", e)));
    }
    if (fallas.length) return json({ ...(await panel()), aviso: `Rendido. Sin anotar en la operación → ${fallas.join(" · ")}` });
  } else if (b.accion === "borrar_viaje") {
    // Solo viajes de prueba o sin ninguna entrega hecha: lo demás es historia de plata.
    const v = filas(await ac(`/reparto_viajes?id=eq.${b.viaje_id}&select=id,repartidores(prueba),reparto_paradas(estado)`))[0];
    if (!v) return error("Ese viaje no existe", 404);
    if (!v.repartidores?.prueba && (v.reparto_paradas || []).some((p) => p.estado === "entregado")) return error("Ese viaje tiene entregas hechas");
    await ac(`/reparto_viajes?id=eq.${v.id}`, { method: "DELETE" });
  } else if (b.accion === "retiro") {
    // Alta o corrección de un retiro: mandar al flete a una dirección, en un horario, a buscar cajas y/o
    // a dejar plata. Una vez hecho ya no se corrige (queda en el viaje).
    if (b.id && !esId(b.id)) return error("Falta el retiro");
    const nombre = String(b.nombre || "").trim().slice(0, 80), direccion = String(b.direccion || "").trim().slice(0, 160);
    if (!nombre) return error("Falta dónde o a quién se le retira");
    if (!direccion || !/\d/.test(direccion)) return error("Falta la dirección con la altura");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.dia || ""))) return error("Falta el día");
    const desde = horaDe(b.desde), hasta = horaDe(b.hasta);
    if (desde == null || hasta == null) return error("Revisá el horario");
    if (!!desde !== !!hasta) return error("Poné desde y hasta qué hora");
    if (desde && hasta <= desde) return error("El horario termina antes de empezar");
    const fila = {
      nombre, direccion, dia: b.dia, franja: desde ? `${desde} a ${hasta}` : null,
      localidad: String(b.localidad || "").trim().slice(0, 80) || null, telefono: String(b.telefono || "").trim().slice(0, 40) || null,
      bultos: Math.min(9999, Math.max(0, Math.round(num(b.bultos)))) || null,
      llevar_usd: Math.max(0, r2(num(b.llevar_usd))), llevar_ars: Math.max(0, r2(num(b.llevar_ars))),
      notas: String(b.notas || "").trim().slice(0, 300) || null,
    };
    const r = b.id
      ? await ac(`/reparto_retiros?id=eq.${b.id}&estado=eq.pendiente`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(fila) })
      : await ac("/reparto_retiros", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(fila) });
    if (!filas(r)[0]) return error("No se pudo guardar", 500);
  } else if (b.accion === "asignar") {
    // La oficina le arma el viaje a un repartidor: los envíos o retiros elegidos entran directo en su ruta
    // (se le abre el viaje, o se suman al que ya tiene abierto). No hace falta que él confirme nada.
    const BASES = ["argencargo", "mybox", "retiro"];
    const items = (Array.isArray(b.items) ? b.items : []).filter((i) => BASES.includes(i?.base) && esId(i?.id)).slice(0, 100);
    if (!items.length) return error("Elegí qué envíos");
    if (!esId(b.repartidor_id)) return error("Falta el repartidor");
    const rep = filas(await ac(`/repartidores?id=eq.${b.repartidor_id}&select=*`))[0];
    if (!rep || !rep.activo) return error("Ese repartidor no está activo");
    if (rep.prueba) return error("Es un repartidor de prueba: no se le dan envíos reales");
    const pedidos = items.map(claveEnvio);
    const [todos, viaje] = await Promise.all([cargarEnvios("pendientes"), viajeAbierto(rep)]);
    const envios = todos.filter((e) => pedidos.includes(claveEnvio(e)));
    if (!envios.length) return error("Esos envíos ya no están para repartir");
    // Un viaje armado solo con cosas de otro día lleva la fecha de ese día.
    const hoy = hoyAR(), dias = envios.map((e) => String(e.dia || "").slice(0, 10)).filter(Boolean).sort();
    const r = await subirAlViaje(rep, viaje, envios, dias.length === envios.length && dias[0] > hoy ? dias[0] : hoy);
    if (r.fallo) return error("No se pudo armar el viaje", 500);
    if (!r.sumados) return error("Ya los lleva otro repartidor", 409);
    const sumados = envios.filter((e) => r.viaje.paradas.some((p) => p.base === e.base && p.operation_id === e.id));
    waitUntil(avisarViaje(rep, sumados, r.eraNuevo).catch((e) => console.error("[reparto] aviso de viaje", e)));
    if (r.ocupados) return json({ ...(await panel()), aviso: `${r.ocupados} ya ${r.ocupados === 1 ? "lo" : "los"} lleva otro repartidor` });
  } else if (b.accion === "sacar") {
    // Saca del viaje una parada que todavía no se resolvió: el envío vuelve a Para repartir. Si el viaje
    // queda vacío se borra; si no, se reordena lo que queda.
    if (!esId(b.parada_id)) return error("Falta la parada");
    const p = filas(await ac(`/reparto_paradas?id=eq.${b.parada_id}&estado=eq.cargado&select=id,viaje_id,reparto_viajes(estado,repartidor_id)`))[0];
    if (!p || p.reparto_viajes?.estado !== "abierto") return error("Esa parada ya no está en el viaje");
    await ac(`/reparto_paradas?id=eq.${p.id}&estado=eq.cargado`, { method: "DELETE" });
    const v = await viajeAbierto({ id: p.reparto_viajes.repartidor_id });
    if (v && v.id === p.viaje_id) {
      if (!v.paradas.length) await ac(`/reparto_viajes?id=eq.${v.id}`, { method: "DELETE" });
      else await replanificar(v, { reordenar: true });
    }
  } else if (b.accion === "entregar" || b.accion === "no_entregado") {
    // La oficina resuelve la parada por el repartidor (entregó y no lo marcó en la app). Hace lo mismo que
    // cuando lo marca él: la operación queda entregada, el cobro se anota y el efectivo queda a su nombre
    // hasta que lo rinda.
    const { rep, viaje, p } = await deParada(b.parada_id);
    if (!p) return error("Esa parada ya no está en un viaje abierto");
    const cobros = (Array.isArray(b.cobros) ? b.cobros : []).map((c) => ({ monto: typeof c?.monto === "number" ? c.monto : num(c?.monto), moneda: c?.moneda }));
    const r = await resolverParada({ viaje, rep, p, entregado: b.accion === "entregar", b: { cobros, motivo: b.motivo, nota: b.nota, cajas: b.cajas, dejo: b.dejo }, oficina: true });
    if (r.error) return error(r.error, r.status || 400);
  } else if (b.accion === "mover") {
    // Cambiar una parada de lugar entre las que faltan: un paso arriba o abajo, antes de otra, o al final.
    const { viaje, p } = await deParada(b.parada_id);
    if (!p) return error("Esa parada ya no está en un viaje abierto");
    const faltan = viaje.paradas.filter((x) => x.estado === "cargado");
    const i = faltan.findIndex((x) => x.id === p.id);
    let j = i + (b.hacia === "arriba" ? -1 : 1);
    if (b.al_final) j = faltan.length - 1;
    else if (esId(b.antes_de)) { const resto = faltan.filter((x) => x.id !== p.id), k = resto.findIndex((x) => x.id === b.antes_de); j = k < 0 ? i : k; }
    if (j >= 0 && j < faltan.length && j !== i) {
      faltan.splice(j, 0, faltan.splice(i, 1)[0]);
      viaje.paradas = [...viaje.paradas.filter((x) => x.estado !== "cargado"), ...faltan];
      faltan.forEach((x) => { x.orden = -1; }); // fuerza a renumerar
      await replanificar(viaje, { reordenar: false });
    }
  } else if (b.accion === "pasar") {
    // La parada pasa al viaje de otro repartidor (se le abre uno si no tiene). El que la tenía conserva su
    // orden; al que la recibe se le reacomoda la ruta.
    const { rep, viaje, p } = await deParada(b.parada_id);
    if (!p) return error("Esa parada ya no está en un viaje abierto");
    if (!esId(b.repartidor_id) || b.repartidor_id === rep.id) return error("Elegí otro repartidor");
    const otro = filas(await ac(`/repartidores?id=eq.${b.repartidor_id}&select=*`))[0];
    if (!otro || !otro.activo) return error("Ese repartidor no está activo");
    if (otro.prueba || rep.prueba) return error("Con un repartidor de prueba no se pasan paradas");
    let destino = await viajeAbierto(otro);
    const eraNuevo = !destino;
    if (!destino) {
      destino = filas(await ac("/reparto_viajes", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ repartidor_id: otro.id, fecha: viaje.fecha || hoyAR() }) }))[0];
      if (!destino) return error("No se pudo armar el viaje", 500);
      destino.paradas = [];
    }
    const mov = filas(await ac(`/reparto_paradas?id=eq.${p.id}&estado=eq.cargado`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ viaje_id: destino.id, orden: 999 }) }))[0];
    if (!mov) { if (eraNuevo) await ac(`/reparto_viajes?id=eq.${destino.id}`, { method: "DELETE" }); return error("No se pudo pasar", 500); }
    destino.paradas.push(mov);
    viaje.paradas = viaje.paradas.filter((x) => x.id !== p.id);
    await Promise.all([
      replanificar(destino, { reordenar: true }),
      viaje.paradas.length ? replanificar(viaje, { reordenar: false }) : ac(`/reparto_viajes?id=eq.${viaje.id}`, { method: "DELETE" }),
    ]);
    waitUntil(avisarViaje(otro, [{ base: p.base }], eraNuevo).catch((e) => console.error("[reparto] aviso de viaje", e)));
  } else if (b.accion === "terminar") {
    // Cerrar el viaje desde la oficina: pasa a Pagos con los km medidos.
    if (!esId(b.viaje_id)) return error("Falta el viaje");
    const v = filas(await ac(`/reparto_viajes?id=eq.${b.viaje_id}&estado=eq.abierto&select=id,repartidor_id`))[0];
    const rep = v ? filas(await ac(`/repartidores?id=eq.${v.repartidor_id}&select=*`))[0] : null;
    const viaje = rep ? await viajeAbierto(rep) : null;
    if (!viaje || viaje.id !== b.viaje_id) return error("Ese viaje ya no está abierto");
    const r = await terminarViaje(viaje, rep);
    if (r.error) return error(r.faltan === 1 ? "Queda 1 parada sin resolver" : `Quedan ${r.faltan} paradas sin resolver`);
  } else if (b.accion === "borrar_retiro") {
    // Si alguna vez estuvo en un viaje queda cancelado (para no dejar paradas huérfanas); si no, se borra.
    if (!esId(b.id)) return error("Falta el retiro");
    const usado = filas(await ac(`/reparto_paradas?base=eq.retiro&operation_id=eq.${b.id}&select=id&limit=1`)).length > 0;
    await ac(`/reparto_retiros?id=eq.${b.id}&estado=eq.pendiente`, usado ? { method: "PATCH", body: JSON.stringify({ estado: "cancelado" }) } : { method: "DELETE" });
  } else return error("Acción desconocida");

  // Lo que bajó de un flete o cambió de manos: se actualiza el «En reparto» de la operación.
  if (["sacar", "pasar", "borrar_viaje", "borrar_repartidor"].includes(b.accion)) await marcarEnReparto();
  return json(await panel());
}
