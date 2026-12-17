// GET /api/crm/operaciones — vista de control de las operaciones para el vendedor (16/12/2026).
// Solo lectura: dónde está cada carga, para poder contestarle al cliente. El vendedor recibe las de
// SUS clientes; el dueño, todas (con el vendedor de cada una). No viaja ningún costo: del dinero,
// solo el presupuesto y si está cobrada. GET ?id=<operación> → el seguimiento y los bultos de una.
import { usuarioConRol } from "../../../../lib/auth-server";
import { leer, enLotes, duenios } from "../../../../lib/crm-vendedor";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const COLS = "id,operation_code,client_id,channel,status,description,origin,service_type,maritime_mode,created_at,eta,arrived_at_origin_at,dispatched_at,arrived_in_argentina_at,cleared_customs_at,delivery_ready_at,delivered_at,delivery_completed_at,closed_at,international_tracking,international_carrier,gross_weight_kg,cbm,budget_total,is_collected,collected_amount,delivery_choice,delivery_day,retenida_at,lost_in_customs_at,has_battery,mybox_op_id";

export async function GET(req) {
  const u = await usuarioConRol(req);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  const propio = u.esVendedor ? u.id : null; // null = ve todo (dueño y oficina)
  try {
    const url = new URL(req.url); const id = url.searchParams.get("id");
    if (id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Falta la operación" }, { status: 400 });
      const op = (await leer(`/operations?select=id,client_id&id=eq.${id}`))[0];
      if (!op) return Response.json({ error: "No existe" }, { status: 404 });
      if (propio) { const d = await duenios([op.client_id]); if (d.porId[op.client_id]?.vendedor !== propio) return Response.json({ error: "Sin permiso" }, { status: 403 }); }
      const [ev, bultos, items, vuelos, cont] = await Promise.all([
        leer(`/tracking_events?select=title,description,location,occurred_at&operation_id=eq.${id}&is_visible_to_client=eq.true&order=occurred_at.desc&limit=40`),
        leer(`/operation_packages?select=quantity,length_cm,width_cm,height_cm,gross_weight_kg,national_tracking&operation_id=eq.${id}&order=package_number.asc`),
        leer(`/operation_items?select=description,quantity&operation_id=eq.${id}&limit=40`),
        leer(`/flight_operations?select=flights(flight_code,status,international_tracking,international_carrier,dispatched_at,carrier_delivered_at,retenido_at,extraviado_at)&operation_id=eq.${id}`),
        leer(`/operation_containers?select=container_number,shipping_line,vessel,etd,eta,eta_naviera,tracking_last&operation_id=eq.${id}`),
      ]);
      return Response.json({ eventos: ev, bultos, items, vuelos: vuelos.map((v) => v.flights).filter(Boolean), contenedores: cont });
    }
    const desde = new Date(Date.now() - 60 * 864e5).toISOString();
    const ops = await leer(`/operations?select=${COLS}&status=neq.cancelada&or=(status.neq.operacion_cerrada,closed_at.gte.${desde})&order=created_at.desc&limit=1000`);
    const d = await duenios([...new Set(ops.map((o) => o.client_id).filter(Boolean))]);
    const vuelos = await enLotes(ops.filter((o) => String(o.channel).startsWith("aereo")).map((o) => o.id), (l) => `/flight_operations?select=operation_id,flights(flight_code,international_tracking,international_carrier)&operation_id=in.(${l})`);
    const vuelo = {}; vuelos.forEach((v) => { if (v.flights) vuelo[v.operation_id] = v.flights; });
    const lista = ops.map((o) => {
      const c = d.porId[o.client_id] || { codigo: "", nombre: "—", empresa: "", chat: null, vendedor: d.duenio }; const f = vuelo[o.id];
      return { id: o.id, codigo: o.operation_code, cliente: c.nombre, clienteCodigo: c.codigo, empresa: c.empresa, chat: c.chat, vendedor: c.vendedor, canal: o.channel, modo: o.maritime_mode || null, estado: o.status, descripcion: o.description || "", origen: o.origin || "",
        creada: o.created_at, eta: o.eta, enOrigen: o.arrived_at_origin_at, despachada: o.dispatched_at, enArgentina: o.arrived_in_argentina_at, liberada: o.cleared_customs_at, lista: o.delivery_ready_at || o.delivered_at, entregada: o.delivery_completed_at, cerrada: o.closed_at,
        guia: f?.international_tracking || o.international_tracking || "", courier: f?.international_carrier || o.international_carrier || "", vuelo: f?.flight_code || "",
        kg: Number(o.gross_weight_kg || 0), cbm: Number(o.cbm || 0), total: Number(o.budget_total || 0), cobrada: !!o.is_collected, entrega: o.delivery_choice || "", dia: o.delivery_day || null,
        retenida: !!o.retenida_at, perdida: !!o.lost_in_customs_at, baterias: !!o.has_battery, mybox: !!o.mybox_op_id };
    });
    // Las cargas del marítimo por etapas (maritime_shipments) que todavía no son una operación.
    const hace60 = Date.now() - 60 * 864e5;
    const mar = (await leer("/maritime_shipments?select=id,shipment_code,tracking_number,product_description,client_id,status,created_at,received_at,shipped_to_ar_at,maritime_containers(code,status,departed_at,eta,eta_naviera,arrived_at,port_arrived_at,shipping_line,tracking_vessel)&operation_id=is.null&client_id=not.is.null&order=created_at.desc&limit=1000"))
      .filter((m) => { const c = m.maritime_containers; const llego = c?.status === "arribado" ? new Date(c.port_arrived_at || c.arrived_at || m.created_at).getTime() : null; return !llego || llego > hace60; });
    const dm = await duenios([...new Set(mar.map((m) => m.client_id))]);
    mar.forEach((m) => {
      const c = dm.porId[m.client_id] || { codigo: "", nombre: "—", empresa: "", chat: null, vendedor: d.duenio }; const k = m.maritime_containers || null;
      lista.push({ id: `m:${m.id}`, codigo: m.shipment_code || "Marítimo", cliente: c.nombre, clienteCodigo: c.codigo, empresa: c.empresa, chat: c.chat, vendedor: c.vendedor, canal: "maritimo_negro", modo: null,
        estado: m.status === "proveedor" ? "pendiente" : m.status === "en_deposito" ? "en_deposito_origen" : k?.status === "arribado" ? "arribo_argentina" : "en_transito", descripcion: m.product_description || "", origen: "",
        creada: m.created_at, eta: k?.eta_naviera || k?.eta || null, enOrigen: m.received_at, despachada: m.shipped_to_ar_at || k?.departed_at || null, enArgentina: k?.status === "arribado" ? k.port_arrived_at || k.arrived_at : null, liberada: null, lista: null, entregada: null, cerrada: null,
        guia: m.tracking_number || "", courier: "", vuelo: k?.code || "", buque: [k?.tracking_vessel, k?.shipping_line].filter(Boolean).join(" · "), kg: 0, cbm: 0, total: 0, cobrada: false, entrega: "", dia: null, retenida: false, perdida: false, baterias: false, mybox: false, maritima: true });
    });
    const mias = lista.filter((o) => !propio || o.vendedor === propio);
    return Response.json({ ops: mias, vendedores: propio ? [] : d.vendedores });
  } catch (e) { return Response.json({ error: "No se pudieron leer las operaciones" }, { status: 500 }); }
}
