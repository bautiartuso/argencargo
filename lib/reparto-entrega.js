// Lo que pasa al resolver una parada del reparto y al cerrar un viaje (17/12/2026). Antes vivía en
// /api/reparto/[token]; ahora lo usan la app del repartidor y Admin → Reparto, porque la oficina también
// puede marcar una entrega (el repartidor entregó y no lo tocó en la app) y cerrar el viaje.
import { ac, mb, cargarEnvios, origenOficina, medir, subirFoto, replanificar, marcarEnReparto } from "./reparto";
import { anotarCobro } from "./reparto-plata";
import { cerrarEntregadas } from "./autocierre";
import { waitUntil } from "@vercel/functions";

const filas = (r) => (Array.isArray(r?.body) ? r.body : []);
const EN_CAMINO = ["pendiente", "en_deposito_origen", "en_preparacion", "en_transito", "arribo_argentina", "en_aduana"];
export const MOTIVOS = { no_estaba: "no había nadie", direccion: "la dirección está mal", rechazo: "no lo quiso recibir", sin_pago: "no tenía el pago", sin_carga: "no tenían la carga lista", otro: "otro motivo" };

// Estado al día de lo que está cargado: si el cliente pagó por transferencia mientras el auto está en la
// calle, el repartidor lo tiene que ver como pago. `cambio` avisa que la oficina la sacó del reparto.
export async function alDia(viaje, rep) {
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

// Entregado o no se pudo. `b` trae lo que se cargó: cobros, motivo, nota, foto y, en un retiro, cajas y
// si dejó la plata. `oficina` = lo marcó la oficina por el repartidor: el efectivo que figure cobrado lo
// sigue teniendo él hasta que lo rinda. Devuelve { ok } o { error, status }.
export async function resolverParada({ viaje, rep, p, entregado, b = {}, oficina = false }) {
  const deOficina = oficina ? " (lo marcó la oficina)" : "";
  // Si es la próxima de la lista, el recorrido no cambia y no hace falta volver a medirlo.
  const eraLaProxima = viaje.paradas.filter((x) => x.estado === "cargado")[0]?.id === p.id;
  await alDia(viaje, rep);
  const ahora = new Date().toISOString();
  const esRetiro = p.base === "retiro";
  // Retiro: la plata que llevaba para dejar ahí se la dio la oficina. Si la dejó queda en `pagos`; si no
  // la dejó (o no pudo retirar) la sigue teniendo él: va en `cobros` con devuelve y entra en lo que
  // tiene para rendir. No hay nada que cobrar.
  const llevaba = esRetiro ? ["USD", "ARS"].map((moneda) => ({ monto: Math.round(Number(p.datos?.llevar?.[moneda] || 0) * 100) / 100, moneda })).filter((c) => c.monto > 0) : [];
  if (esRetiro && entregado && llevaba.length && typeof b.dejo !== "boolean") return { error: oficina ? "Marcá si dejó la plata" : "Marcá si dejaste la plata" };
  const dejo = esRetiro && entregado && llevaba.length > 0 && b.dejo === true;
  const cobros = esRetiro ? (dejo ? [] : llevaba.map((c) => ({ ...c, metodo: "efectivo", devuelve: true })))
    : entregado ? (Array.isArray(b.cobros) ? b.cobros : []).map((c) => ({ monto: Math.round(Number(String(c.monto).replace(",", ".")) * 100) / 100, moneda: c.moneda === "ARS" ? "ARS" : "USD", metodo: "efectivo" })).filter((c) => c.monto > 0).slice(0, 4) : [];
  const cajas = esRetiro && entregado ? Math.max(0, Math.min(9999, Math.round(Number(String(b.cajas ?? "").replace(/\D/g, "")) || 0))) : null;
  const motivo = entregado ? null : MOTIVOS[b.motivo] ? b.motivo : "otro";
  const nota = String(b.nota || "").trim().slice(0, 300) || null;
  const foto_path = entregado && b.foto ? await subirFoto(`${viaje.id}/${p.id}.jpg`, b.foto) : null;
  const upd = await ac(`/reparto_paradas?id=eq.${p.id}&estado=eq.cargado`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ estado: entregado ? "entregado" : "no_entregado", cobros: cobros.length ? cobros : null, pagos: dejo ? llevaba : null, cajas, motivo, nota, resuelto_at: ahora, datos: p.datos, foto_path }) });
  if (!filas(upd)[0]) return { error: "No se pudo guardar", status: 500 };
  Object.assign(p, filas(upd)[0]);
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
      await ac("/op_communications", { method: "POST", body: JSON.stringify({ operation_id: p.operation_id, type: "note", direction: "in", content: entregado ? `🚚 ${rep.nombre} entregó el envío${deOficina}.\n${cobroTxt}${anotTxt}${foto_path ? "\nCon foto de la entrega (Admin → Reparto)" : ""}${nota ? `\nNota: ${nota}` : ""}` : `🚚 ${rep.nombre} no pudo entregar${deOficina}: ${MOTIVOS[motivo]}${nota ? `\nNota: ${nota}` : ""}` }) });
    }
    // 4) Entregada y cobrada completa: se cierra en el momento, sin esperar la pasada de cada hora.
    //    Va después de responder, para que el repartidor no espere el mail de cierre.
    if (entregado && p.base === "argencargo") waitUntil(cerrarEntregadas({ soloId: p.operation_id }).catch((e) => console.error("[reparto] cierre", e)));
  }
  // Ya no está arriba del flete: deja de figurar «En reparto» (después de responder).
  if (!rep.prueba && !esRetiro) waitUntil(marcarEnReparto().catch((e) => console.error("[reparto] en reparto", e)));
  if (!eraLaProxima) await replanificar(viaje, { reordenar: false });
  return { ok: true };
}

// Cierra el viaje: mide lo recorrido (oficina → paradas en el orden en que se resolvieron → oficina, si se
// le paga la vuelta) y deja el pago por km. Devuelve { km, pago } o { error, faltan }.
export async function terminarViaje(viaje, rep) {
  if (!viaje) return { error: "No hay viaje abierto", faltan: 0 };
  const faltan = viaje.paradas.filter((p) => p.estado === "cargado").length;
  if (faltan) return { error: "Quedan paradas sin resolver", faltan };
  const oficina = await origenOficina();
  const visitadas = viaje.paradas.filter((p) => p.lat != null).sort((a, b2) => String(a.resuelto_at).localeCompare(String(b2.resuelto_at)));
  const m = await medir([oficina, ...visitadas, ...(rep.cuenta_vuelta ? [oficina] : [])]);
  const km = Math.round(m.metros / 100) / 10;
  const tarifa = Number(rep.tarifa_km_ars || 0);
  await ac(`/reparto_viajes?id=eq.${viaje.id}`, { method: "PATCH", body: JSON.stringify({ estado: "terminado", km, tarifa_km_ars: tarifa, pago_ars: Math.round(km * tarifa), terminado_at: new Date().toISOString() }) });
  return { km, pago: Math.round(km * tarifa) };
}
