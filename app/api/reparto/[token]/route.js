// /api/reparto/[token] — app de los repartidores (13/11/2026). El token es el link personal de cada uno.
// GET  → lo que hay para cargar (envíos a domicilio coordinados de Argencargo y MyBox), su viaje abierto
//        con la ruta ordenada y la plata (lo que tiene para rendir y lo que se le debe por kilómetro).
// POST → { accion }: cargar · quitar · mover · ordenar · entregar · no_entregado · terminar.
// Al entregar se marca la operación como entregada en su sistema y queda una nota con lo que cobró; el
// cobro lo registra la oficina (no se toca la plata de la operación desde acá). Los repartidores de
// prueba ven entregas ya hechas y no escriben nada en las operaciones.
// Retiros (11/12/2026): paradas con base "retiro" que no son una operación (ir a buscar cajas y/o dejar
// plata). Al confirmarlo se guarda cuántas cajas trajo y si dejó la plata; no se toca ninguna operación.
// Asignaciones (15/12/2026): lo que la oficina le dio a un repartidor lo ve solo él (marcado `asignado`);
// lo que no tiene dueño lo siguen viendo todos. Nadie puede cargar lo que es de otro.
import { ac, mb, hayMyBox, cargarEnvios, ubicar, origenOficina, ordenar, medir, subirFoto, pagoViaje, asignaciones, claveEnvio } from "../../../../lib/reparto";
import { hoyAR } from "../../../../lib/fecha-ar";
import { anotarCobro } from "../../../../lib/reparto-plata";
import { enviarPush, hayPush } from "../../../../lib/push-web";
import { cerrarEntregadas } from "../../../../lib/autocierre";
import { waitUntil } from "@vercel/functions";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
// Las dos bases están en San Pablo: corriendo ahí, cada consulta tarda milésimas en vez de cruzar a
// Estados Unidos y volver (eran más de veinte por acción, una atrás de la otra).
// Región: San Pablo, al lado de las dos bases. Se fija en vercel.json (functions → app/api/reparto/**).

const filas = (r) => (Array.isArray(r?.body) ? r.body : []);
const json = (o, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });
const EN_CAMINO = ["pendiente", "en_deposito_origen", "en_preparacion", "en_transito", "arribo_argentina", "en_aduana"];
const MOTIVOS = { no_estaba: "no había nadie", direccion: "la dirección está mal", rechazo: "no lo quiso recibir", sin_pago: "no tenía el pago", sin_carga: "no tenían la carga lista", otro: "otro motivo" };

async function repartidorDe(token) {
  if (!/^[a-f0-9]{16,64}$/.test(String(token || ""))) return null;
  return filas(await ac(`/repartidores?token=eq.${token}&activo=eq.true&select=*&limit=1`))[0] || null;
}

// El viaje abierto con sus paradas, en una sola consulta.
async function viajeAbierto(rep) {
  const v = filas(await ac(`/reparto_viajes?repartidor_id=eq.${rep.id}&estado=eq.abierto&select=*,paradas:reparto_paradas(*)&order=created_at.desc&limit=1`))[0];
  if (!v) return null;
  v.paradas = (Array.isArray(v.paradas) ? v.paradas : []).sort((a, b) => Number(a.orden) - Number(b.orden) || String(a.cargado_at).localeCompare(String(b.cargado_at)));
  return v;
}

// Reordena lo que falta entregar (si se pide), numera las paradas y vuelve a medir el recorrido.
async function replanificar(viaje, { reordenar }) {
  const oficina = await origenOficina();
  const hechas = viaje.paradas.filter((p) => p.estado !== "cargado").sort((a, b) => String(a.resuelto_at).localeCompare(String(b.resuelto_at)));
  let faltan = viaje.paradas.filter((p) => p.estado === "cargado");
  if (reordenar) {
    const desde = [...hechas].reverse().find((p) => p.lat != null) || oficina;
    faltan = ordenar(faltan.map((p) => ({ ...p, franja: p.datos?.franja })), desde).map((p) => viaje.paradas.find((x) => x.id === p.id));
  }
  const lista = [...hechas, ...faltan];
  const ubicadas = lista.filter((p) => p.lat != null && p.lng != null);
  // Se numeran las paradas y se mide el recorrido al mismo tiempo.
  const [m] = await Promise.all([
    medir([oficina, ...ubicadas]),
    ...lista.map((p, i) => (p.orden === i ? null : ac(`/reparto_paradas?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ orden: i }) }))),
  ]);
  lista.forEach((p, i) => { p.orden = i; });
  const llegada = {};
  ubicadas.forEach((p, i) => { if (m.tramos[i]) llegada[p.id] = m.tramos[i]; });
  const ruta = { llegada, dibujo: m.dibujo, metros: m.metros, estimado: m.estimado };
  await ac(`/reparto_viajes?id=eq.${viaje.id}`, { method: "PATCH", body: JSON.stringify({ ruta }) });
  viaje.paradas = lista;
  viaje.ruta = ruta;
  return viaje;
}

// Estado al día de lo que está cargado: si el cliente pagó por transferencia mientras el auto está en la
// calle, el repartidor lo tiene que ver como pago. `cambio` avisa que la oficina la sacó del reparto.
async function alDia(viaje, rep) {
  if (!viaje || rep.prueba) return;
  const carg = viaje.paradas.filter((p) => p.estado === "cargado");
  if (!carg.length) return;
  const de = (base) => carg.filter((p) => p.base === base).map((p) => p.operation_id);
  const vivos = await cargarEnvios({ ids: { argencargo: de("argencargo"), mybox: de("mybox"), retiro: de("retiro") } });
  for (const p of carg) {
    const e = vivos.find((x) => x.base === p.base && x.id === p.operation_id);
    if (!e) continue;
    if (p.base === "retiro") {
      // Un retiro lo puede corregir la oficina con el auto ya en la calle: se muestra lo último que cargó.
      const { id, base, codigo, vigente, ...vivo } = e;
      p.datos = { ...p.datos, ...vivo };
    } else p.datos = { ...p.datos, saldo: e.saldo, pagado: e.pagado, metodo: e.metodo, telefono: e.telefono || p.datos.telefono, llega_con: e.llega_con, franja: e.franja || p.datos.franja };
    p.cambio = !e.vigente;
  }
}

const sumaRendir = (paradas) => {
  const t = { USD: 0, ARS: 0 };
  for (const p of paradas) if (!p.rendido_at) for (const c of p.cobros || []) if (c.metodo === "efectivo") t[c.moneda === "ARS" ? "ARS" : "USD"] += Number(c.monto || 0);
  return t;
};

// Todo lo que muestra la app. Las lecturas que no dependen una de otra salen juntas.
async function estado(rep) {
  const [viaje, envios, cargadas, viejos, oficina, asig] = await Promise.all([
    viajeAbierto(rep).then(async (v) => { await alDia(v, rep); return v; }),
    cargarEnvios(rep.prueba ? "prueba" : "pendientes"),
    ac(`/reparto_paradas?estado=eq.cargado&select=base,operation_id`),
    ac(`/reparto_viajes?repartidor_id=eq.${rep.id}&estado=eq.terminado&select=id,fecha,km,km_manual,tarifa_km_ars,pago_ars,pago_manual_ars,pagado_at,reparto_paradas(base,estado,cobros,rendido_at)&order=terminado_at.desc&limit=30`),
    origenOficina(),
    rep.prueba ? {} : asignaciones(),
  ]);
  const enAuto = new Set(filas(cargadas).map((p) => `${p.base}:${p.operation_id}`));
  // En prueba, lo que ya pasó por el viaje abierto no vuelve a ofrecerse.
  if (rep.prueba) for (const p of viaje?.paradas || []) enAuto.add(`${p.base}:${p.operation_id}`);
  const sinCargar = envios.filter((e) => !enAuto.has(claveEnvio(e)) && (!asig[claveEnvio(e)] || asig[claveEnvio(e)] === rep.id));
  for (const e of sinCargar) if (asig[claveEnvio(e)]) e.asignado = true;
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
    const [todos, asig] = await Promise.all([cargarEnvios(rep.prueba ? "prueba" : "pendientes"), rep.prueba ? {} : asignaciones()]);
    const pedidosVivos = todos.filter((e) => pedidos.includes(claveEnvio(e)));
    // Lo que la oficina le dio a otro repartidor no se puede cargar (pantalla vieja).
    const envios = pedidosVivos.filter((e) => !asig[claveEnvio(e)] || asig[claveEnvio(e)] === rep.id);
    const ajenos = pedidosVivos.length - envios.length;
    if (!envios.length) return error(ajenos ? "La oficina se los dio a otro repartidor" : "Esos envíos ya no están para repartir");
    await ubicar(envios, 12);
    if (!viaje) {
      const nuevo = await ac("/reparto_viajes", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ repartidor_id: rep.id, fecha: hoyAR() }) });
      viaje = filas(nuevo)[0];
      if (!viaje) return error("No se pudo abrir el viaje", 500);
      viaje.paradas = [];
    }
    let ocupados = ajenos;
    const altas = await Promise.all(envios.map((e) => {
      const { lat, lng, id, base, codigo, vigente, ...datos } = e;
      return ac("/reparto_paradas", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ viaje_id: viaje.id, base, operation_id: id, operation_code: codigo || null, orden: 999, datos, lat, lng }) });
    }));
    for (const ins of altas) { if (filas(ins)[0]) viaje.paradas.push(filas(ins)[0]); else ocupados++; }
    if (!viaje.paradas.length) { await ac(`/reparto_viajes?id=eq.${viaje.id}`, { method: "DELETE" }); return error("Ya los tiene otro repartidor", 409); }
    await replanificar(viaje, { reordenar: true });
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
    // Si es la próxima de la lista, el recorrido no cambia y no hace falta volver a medirlo.
    const eraLaProxima = viaje.paradas.filter((x) => x.estado === "cargado")[0]?.id === p.id;
    await alDia(viaje, rep);
    const ahora = new Date().toISOString();
    const entregado = b.accion === "entregar";
    const esRetiro = p.base === "retiro";
    // Retiro: la plata que llevaba para dejar ahí se la dio la oficina. Si la dejó queda en `pagos`; si no
    // la dejó (o no pudo retirar) la sigue teniendo él: va en `cobros` con devuelve y entra en lo que
    // tiene para rendir. No hay nada que cobrar.
    const llevaba = esRetiro ? ["USD", "ARS"].map((moneda) => ({ monto: Math.round(Number(p.datos?.llevar?.[moneda] || 0) * 100) / 100, moneda })).filter((c) => c.monto > 0) : [];
    if (esRetiro && entregado && llevaba.length && typeof b.dejo !== "boolean") return error("Marcá si dejaste la plata");
    const dejo = esRetiro && entregado && llevaba.length > 0 && b.dejo === true;
    const cobros = esRetiro ? (dejo ? [] : llevaba.map((c) => ({ ...c, metodo: "efectivo", devuelve: true })))
      : entregado ? (Array.isArray(b.cobros) ? b.cobros : []).map((c) => ({ monto: Math.round(Number(String(c.monto).replace(",", ".")) * 100) / 100, moneda: c.moneda === "ARS" ? "ARS" : "USD", metodo: "efectivo" })).filter((c) => c.monto > 0).slice(0, 4) : [];
    const cajas = esRetiro && entregado ? Math.max(0, Math.min(9999, Math.round(Number(String(b.cajas ?? "").replace(/\D/g, "")) || 0))) : null;
    const motivo = entregado ? null : MOTIVOS[b.motivo] ? b.motivo : "otro";
    const nota = String(b.nota || "").trim().slice(0, 300) || null;
    const foto_path = entregado && b.foto ? await subirFoto(`${viaje.id}/${p.id}.jpg`, b.foto) : null;
    const upd = await ac(`/reparto_paradas?id=eq.${p.id}&estado=eq.cargado`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ estado: entregado ? "entregado" : "no_entregado", cobros: cobros.length ? cobros : null, pagos: dejo ? llevaba : null, cajas, motivo, nota, resuelto_at: ahora, datos: p.datos, foto_path }) });
    if (!filas(upd)[0]) return error("No se pudo guardar", 500);
    Object.assign(p, filas(upd)[0]);
    // Hecho: ya no hace falta saber a quién se lo había dado la oficina. (Si no se pudo, sigue siendo suyo.)
    if (!rep.prueba && entregado) await ac(`/reparto_asignaciones?base=eq.${p.base}&operation_id=eq.${p.operation_id}`, { method: "DELETE" });
    if (!rep.prueba && esRetiro) {
      // El retiro queda hecho; si no se pudo, sigue pendiente y vuelve a aparecer para cargar.
      if (entregado) await ac(`/reparto_retiros?id=eq.${p.operation_id}&estado=eq.pendiente`, { method: "PATCH", body: JSON.stringify({ estado: "hecho", hecho_at: ahora }) });
    } else if (!rep.prueba) {
      const cobroTxt = cobros.length ? `Cobró en efectivo ${cobros.map((c) => `${c.moneda} ${c.monto.toLocaleString("es-AR")}`).join(" + ")}` : p.datos?.pagado ? "Ya estaba paga" : "No cobró nada";
      // 1) La operación queda entregada en su sistema.
      if (entregado && p.base === "argencargo") {
        const op = filas(await ac(`/operations?id=eq.${p.operation_id}&select=status,delivered_at,delivery_completed_at`))[0];
        if (op && !op.delivery_completed_at) await ac(`/operations?id=eq.${p.operation_id}`, { method: "PATCH", body: JSON.stringify({ delivery_completed_at: ahora, ...(EN_CAMINO.includes(op.status) ? { status: "entregada", delivered_at: op.delivered_at || ahora } : {}) }) });
      } else if (entregado) {
        const op = filas(await mb(`/operations?id=eq.${p.operation_id}&select=paid_at,delivered_at`))[0];
        if (op && !op.delivered_at) await mb(`/operations?id=eq.${p.operation_id}`, { method: "PATCH", body: JSON.stringify({ delivered_at: ahora, ...(op.paid_at ? { status: "cerrada" } : {}) }) });
      }
      // 2) Lo que cobró se anota como cobro de la operación (si pagó de más, lo que sobra va a su saldo a
      //    favor). Si no se puede anotar, queda el motivo para revisarlo en Admin → Reparto.
      const anotado = entregado ? await anotarCobro({ base: p.base, opId: p.operation_id, cobros, quien: rep.nombre }) : null;
      if (anotado) await ac(`/reparto_paradas?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ anotado }) });
      // 3) Nota en la operación (Argencargo).
      if (p.base === "argencargo") {
        const anotTxt = !anotado ? "" : anotado.ok ? `\nAnotado como cobro: USD ${anotado.usd.toLocaleString("es-AR")}${anotado.cubre ? " (queda cobrada)" : " (queda saldo)"}.${anotado.exceso > 0 ? ` Pagó USD ${anotado.exceso.toLocaleString("es-AR")} de más${anotado.a_favor ? ": quedó como saldo a favor" : ": falta dejarlo como saldo a favor"}.` : ""} El efectivo lo tiene ${rep.nombre} hasta que lo rinda.` : `\n⚠️ El cobro NO se anotó: ${anotado.motivo}. Revisar en Admin → Reparto.`;
        await ac("/op_communications", { method: "POST", body: JSON.stringify({ operation_id: p.operation_id, type: "note", direction: "in", content: entregado ? `🚚 ${rep.nombre} entregó el envío.\n${cobroTxt}${anotTxt}${foto_path ? "\nCon foto de la entrega (Admin → Reparto)" : ""}${nota ? `\nNota: ${nota}` : ""}` : `🚚 ${rep.nombre} no pudo entregar: ${MOTIVOS[motivo]}${nota ? `\nNota: ${nota}` : ""}` }) });
      }
      // 4) Entregada y cobrada completa: se cierra en el momento, sin esperar la pasada de cada hora.
      //    Va después de responder, para que el repartidor no espere el mail de cierre.
      if (entregado && p.base === "argencargo") waitUntil(cerrarEntregadas({ soloId: p.operation_id }).catch((e) => console.error("[reparto] cierre", e)));
    }
    if (!eraLaProxima) await replanificar(viaje, { reordenar: false });
    return json(await estado(rep));
  }

  if (b.accion === "terminar") {
    const faltan = viaje.paradas.filter((p) => p.estado === "cargado").length;
    if (faltan) return error(`Te ${faltan === 1 ? "queda 1 parada" : `quedan ${faltan} paradas`} sin resolver`);
    const oficina = await origenOficina();
    const visitadas = viaje.paradas.filter((p) => p.lat != null).sort((a, b2) => String(a.resuelto_at).localeCompare(String(b2.resuelto_at)));
    const m = await medir([oficina, ...visitadas, ...(rep.cuenta_vuelta ? [oficina] : [])]);
    const km = Math.round(m.metros / 100) / 10;
    const tarifa = Number(rep.tarifa_km_ars || 0);
    await ac(`/reparto_viajes?id=eq.${viaje.id}`, { method: "PATCH", body: JSON.stringify({ estado: "terminado", km, tarifa_km_ars: tarifa, pago_ars: Math.round(km * tarifa), terminado_at: new Date().toISOString() }) });
    return json({ ...(await estado(rep)), cierre: { km, pago: Math.round(km * tarifa) } });
  }

  return error("Acción desconocida");
}
