// GET /api/crm/operaciones — vista de control de las operaciones para el vendedor (16/12/2026).
// Solo lectura: dónde está cada carga, para poder contestarle al cliente. El vendedor recibe las de
// SUS clientes; el dueño, todas (con el vendedor de cada una). No viaja ningún costo: del dinero,
// solo el presupuesto y si está cobrada. GET ?id=<operación> → el seguimiento y los bultos de una.
import { usuarioConRol } from "../../../../lib/auth-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const leer = async (p) => { const k = process.env.SUPABASE_SERVICE_ROLE; const r = await fetch(`${SB_URL}/rest/v1${p}`, { cache: "no-store", headers: { apikey: k, Authorization: `Bearer ${k}` } }); const j = await r.json().catch(() => []); return Array.isArray(j) ? j : []; };
const trozos = (a, n = 80) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const enLotes = async (ids, armar) => (await Promise.all(trozos(ids).map((t) => leer(armar(t.join(",")))))).flat();

const COLS = "id,operation_code,client_id,channel,status,description,origin,service_type,maritime_mode,created_at,eta,arrived_at_origin_at,dispatched_at,arrived_in_argentina_at,cleared_customs_at,delivery_ready_at,delivered_at,delivery_completed_at,closed_at,international_tracking,international_carrier,gross_weight_kg,cbm,budget_total,is_collected,collected_amount,delivery_choice,delivery_day,retenida_at,lost_in_customs_at,has_battery,mybox_op_id";

// De quién es cada cliente: el vendedor de su ficha de cliente; si no, el de su chat; si no, del dueño.
async function duenios(clientIds) {
  const [cli, fichas, perfiles] = await Promise.all([
    enLotes(clientIds, (l) => `/clients?select=id,client_code,first_name,last_name,company_name,vendedor_id&id=in.(${l})`),
    enLotes(clientIds, (l) => `/crm_contacts?select=id,client_id,vendedor_id,last_msg_at&client_id=in.(${l})&order=last_msg_at.desc.nullslast`),
    leer("/profiles?select=id,role,nombre,email,is_vendedor,created_at&role=in.(admin,empleado)&order=created_at.asc"),
  ]);
  const duenio = perfiles.find((p) => p.role === "admin")?.id || null;
  const vendedores = perfiles.filter((p) => p.role === "admin" || p.is_vendedor).map((p) => ({ id: p.id, nombre: p.nombre || String(p.email || "").split("@")[0] }));
  const activos = new Set(vendedores.map((v) => v.id));
  const ficha = {}; fichas.forEach((f) => { if (!ficha[f.client_id]) ficha[f.client_id] = f; });
  const porId = {}; cli.forEach((c) => { const v = c.vendedor_id || ficha[c.id]?.vendedor_id; porId[c.id] = { codigo: c.client_code || "", nombre: `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.company_name || "—", empresa: c.company_name || "", chat: ficha[c.id]?.id || null, vendedor: v && activos.has(v) ? v : duenio }; });
  return { porId, vendedores, duenio };
}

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
    }).filter((o) => !propio || o.vendedor === propio);
    return Response.json({ ops: lista, vendedores: propio ? [] : d.vendedores });
  } catch (e) { return Response.json({ error: "No se pudieron leer las operaciones" }, { status: 500 }); }
}
