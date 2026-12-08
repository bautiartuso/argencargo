// /api/cron/crm-mails — la secuencia de mails del CRM (08/12/2026). Corre tres veces por la mañana,
// de lunes a viernes: mira quién respondió (sale de la secuencia) y manda la tanda que toca, hasta el
// tope del día. Con la secuencia pausada solo revisa respuestas. No manda fines de semana ni feriados.
import { esCronValido } from "../../../../lib/auth-server";
import { mandarTanda, revisarRespuestas, esDiaHabil, numeros } from "../../../../lib/crm-mails";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req) {
  if (!esCronValido(req)) return Response.json({ error: "No autorizado" }, { status: 401 });
  const out = {};
  try {
    const n = await numeros();
    // Sin nadie en la secuencia no hay respuestas que buscar (y no se gasta cupo de Gmail).
    if (Number(n?.enviados) > 0) out.respuestas = await revisarRespuestas().catch((e) => ({ error: e.message }));
    out.tanda = (await esDiaHabil()) ? await mandarTanda() : { enviados: 0, motivo: "no es día hábil" };
    return Response.json({ ok: true, ...out });
  } catch (e) { return Response.json({ ok: false, error: e.message, ...out }, { status: 500 }); }
}
