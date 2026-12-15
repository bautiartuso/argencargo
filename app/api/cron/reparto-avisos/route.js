// Cron cada 10 minutos, de 9 a 21 h de Argentina: avisos a los repartidores (13/11/2026).
// · La primera pasada del día (9 h): "Hola Leo, hoy hay N envíos programados".
// · Después: cada envío a domicilio que se coordina para hoy mismo avisa una sola vez.
// Lo que ya se avisó queda en reparto_avisos. Los repartidores de prueba no reciben estos avisos.
// Lo que la oficina le dio a un repartidor (15/12/2026) solo se le avisa a él; lo sin dueño, a todos.
import { esCronValido } from "../../../../lib/auth-server";
import { ac, cargarEnvios, asignaciones, claveEnvio } from "../../../../lib/reparto";
import { enviarPush, hayPush } from "../../../../lib/push-web";
import { hoyAR } from "../../../../lib/fecha-ar";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const filas = (r) => (Array.isArray(r?.body) ? r.body : []);

export async function GET(req) {
  if (!esCronValido(req)) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!hayPush()) return Response.json({ ok: true, sin_push: true });
  const hoy = hoyAR(), hora = new Date(Date.now() - 3 * 3600e3).getUTCHours();
  if (hora < 9 || hora >= 21) return Response.json({ ok: true, fuera_de_hora: true });
  const subs = filas(await ac("/reparto_push?select=id,endpoint,p256dh,auth,repartidores!inner(id,nombre,token,activo,prueba)&repartidores.activo=eq.true&repartidores.prueba=eq.false"));
  if (!subs.length) return Response.json({ ok: true, suscriptos: 0 });
  const deHoy = (await cargarEnvios("pendientes")).filter((e) => e.dia === hoy);
  const claveResumen = `resumen:${hoy}`, claves = deHoy.map((e) => `envio:${e.base}:${e.id}:${hoy}`);
  const ya = new Set(filas(await ac(`/reparto_avisos?select=clave&created_at=gte.${hoy}T00:00:00-03:00`)).map((a) => a.clave));
  const resumen = !ya.has(claveResumen);
  const nuevos = deHoy.filter((_, i) => !ya.has(claves[i]));
  if (!deHoy.length || (!resumen && !nuevos.length)) {
    if (resumen) await ac("/reparto_avisos", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify([{ clave: claveResumen }]) });
    return Response.json({ ok: true, hoy: deHoy.length, enviados: 0 });
  }
  const asig = await asignaciones();
  // "3 envíos y 1 retiro": un retiro es ir a buscar cajas, no una entrega.
  const cuenta = (lista) => { const r = lista.filter((e) => e.base === "retiro").length, e = lista.length - r; return [e ? `${e} ${e === 1 ? "envío" : "envíos"}` : "", r ? `${r} ${r === 1 ? "retiro" : "retiros"}` : ""].filter(Boolean).join(" y "); };
  let enviados = 0;
  for (const s of subs) {
    const r = s.repartidores;
    // Cada uno se entera de lo suyo y de lo que no tiene dueño.
    const ve = (e) => !asig[claveEnvio(e)] || asig[claveEnvio(e)] === r.id;
    const suHoy = deHoy.filter(ve), suNuevos = nuevos.filter(ve);
    const n = resumen ? suHoy.length : suNuevos.length;
    if (!n) continue;
    const body = resumen
      ? `Hola ${r.nombre}, hoy hay ${cuenta(suHoy)} ${n === 1 ? "programado" : "programados"}. Entrá para ${n === 1 ? "verlo" : "verlos"}.`
      : n === 1 ? `Hola ${r.nombre}, se sumó un ${suNuevos[0].base === "retiro" ? "retiro" : "envío"} para hoy: ${[suNuevos[0].localidad, suNuevos[0].franja && `de ${suNuevos[0].franja}`].filter(Boolean).join(", ")}.` : `Hola ${r.nombre}, se sumaron ${cuenta(suNuevos)} para hoy. Entrá para verlos.`;
    const st = await enviarPush(s, { title: "Reparto", body, url: `/reparto/${r.token}`, tag: resumen ? "resumen" : "nuevo" });
    if (st === 404 || st === 410) await ac(`/reparto_push?id=eq.${s.id}`, { method: "DELETE" });
    else if (st >= 200 && st < 300) enviados++;
  }
  await ac("/reparto_avisos", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify([...(resumen ? [{ clave: claveResumen }] : []), ...claves.filter((c) => !ya.has(c)).map((clave) => ({ clave }))]) });
  return Response.json({ ok: true, hoy: deHoy.length, resumen, nuevos: nuevos.length, enviados });
}
