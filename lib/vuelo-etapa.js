// Etapa de un vuelo en tránsito, según sus operaciones y el tracking del courier. Una sola definición
// para la lista de vuelos del admin y para la CC financiera (transferencia a courier).

// Ops que la aduana argentina ya liberó, según el tracking (FedEx evento CC "Liberación de envíos
// internacionales: importación"; DHL "Despacho aduanero completado" / "Proceso de Aduana finalizado").
// DHL guarda el texto en title/courier_text (description vacía). Solo la aduana de Argentina: FedEx
// también marca CC cuando libera la exportación en origen, y eso no es "liberado" para nosotros.
const FILTRO_LIBERADO = "or=(and(source.eq.fedex,status_code.eq.CC),description.ilike.*despacho%20aduanero%20completado*,courier_text.ilike.*despacho*complet*,courier_text.ilike.*aduan*complet*,courier_text.ilike.*liberad*,description.ilike.*clearance%20processing%20complete*,description.ilike.*liberaci*n%20de%20env*importaci*,title.ilike.*liberaci*n%20de%20env*importaci*,description.ilike.*aduana%20finalizad*,title.ilike.*aduana*finalizad*,courier_text.ilike.*aduana*finalizad*,courier_text.ilike.*clearance*complet*,title.ilike.*liberado%20por*)";

export async function opsLiberadasAduana({ dq, token, ids }) {
  const lib = new Set();
  const lista = [...new Set((ids || []).filter(Boolean))];
  for (let i = 0; i < lista.length; i += 80) {
    const r = await dq("tracking_events", { token, filters: `?operation_id=in.(${lista.slice(i, i + 80).join(",")})&${FILTRO_LIBERADO}&select=operation_id,location,description,courier_text` });
    (Array.isArray(r) ? r : []).filter((x) => /argentin|ezeiza|buenos aires|,\s*AR\b/i.test(`${x.location || ""} ${x.description || ""} ${x.courier_text || ""}`)).forEach((x) => lib.add(x.operation_id));
  }
  return lib;
}

const LLEGO = ["entregada", "operacion_cerrada", "cancelada"];

// f: vuelo despachado. ops: [{id,status}]. liberadas: Set de ids de op (opsLiberadasAduana).
export function etapaVueloEnTransito(f, ops, liberadas) {
  const lista = ops || [];
  // Extraviado por el courier (flights.extraviado_at): no está en tránsito ni llegó.
  if (f.extraviado_at) return { k: "extraviado", l: `Extraviado por ${f.international_carrier || "el courier"}`, c: "#f87171" };
  if (f.retenido_at && !f.liberado_rg_at) return { k: "retenido", l: "Retenido por Aduana", c: "#ef4444" };
  if (f.carrier_delivered_at || (lista.length > 0 && lista.every((o) => LLEGO.includes(o.status)))) return { k: "entregado", l: `Entregado por ${f.international_carrier || "el courier"}`, c: "#22c55e" };
  if (lista.some((o) => liberadas?.has(o.id))) return { k: "liberado", l: "Liberado", c: "#2dd4bf" };
  const nAduana = lista.filter((o) => o.status === "en_aduana").length;
  if (nAduana > 0) return { k: "aduana", l: lista.length > 1 ? `En aduana (${nAduana}/${lista.length})` : "En aduana", c: "#f87171" };
  if (f.dispatched_at && !f.carrier_pickup_at) return { k: "sin_retirar", l: "Sin retirar", c: "#fb923c" };
  return { k: "transito", l: "En tránsito", c: "#60a5fa" };
}
