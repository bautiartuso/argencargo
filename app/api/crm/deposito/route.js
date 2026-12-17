// /api/crm/deposito — el depósito aéreo de China y los reclamos, para el vendedor (16/12/2026).
// El vendedor ve solo lo de SUS clientes; el dueño y la oficina, todo.
//   GET                 → { clientes:[{…cliente, ops:[{codigo, bultos}], sueltos:[bultos]}], reclamos:[…] }
//   GET ?clientes=texto → hasta 8 clientes propios que coinciden (para elegir a quién reclamarle)
//   POST { accion:"reclamar", cliente, tracking, nota } → abre el reclamo con el agente de China
//   POST { accion:"cancelar", tracking, cliente }       → cancela un reclamo que sigue pendiente
// Un reclamo es una fila de deposit_claims por agente que recibe reclamos (igual que desde el portal).
import { usuarioConRol } from "../../../../lib/auth-server";
import { leer, escribir, enLotes, duenios } from "../../../../lib/crm-vendedor";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const UUID = /^[0-9a-f-]{36}$/i;
const norm = (t) => String(t || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const BULTO = "id,operation_id,client_id,quantity,length_cm,width_cm,height_cm,gross_weight_kg,national_tracking,created_at,reenviado_at";
const bulto = (b) => ({ id: b.id, tracking: b.national_tracking || "", cantidad: Number(b.quantity || 1), kg: Number(b.gross_weight_kg || 0), medidas: b.length_cm && b.width_cm && b.height_cm ? `${Number(b.length_cm)}×${Number(b.width_cm)}×${Number(b.height_cm)}` : "", llego: b.created_at });

export async function GET(req) {
  const u = await usuarioConRol(req);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  const propio = u.esVendedor ? u.id : null;
  try {
    const url = new URL(req.url); const q = String(url.searchParams.get("clientes") || "").replace(/[^\p{L}\p{N} ]/gu, " ").trim().slice(0, 40);
    if (url.searchParams.has("clientes")) {
      if (q.length < 2) return Response.json({ clientes: [] });
      const t = encodeURIComponent(`*${q.split(/\s+/).join("*")}*`);
      const cl = await leer(`/clients?select=id,client_code,first_name,last_name,vendedor_id&or=(client_code.ilike.${t},first_name.ilike.${t},last_name.ilike.${t},company_name.ilike.${t})&limit=40`);
      const d = await duenios(cl.map((c) => c.id));
      return Response.json({ clientes: cl.filter((c) => !propio || d.porId[c.id]?.vendedor === propio).slice(0, 8).map((c) => ({ id: c.id, codigo: c.client_code || "", nombre: `${c.first_name || ""} ${c.last_name || ""}`.trim() })) });
    }
    const desde = new Date(Date.now() - 30 * 864e5).toISOString();
    const [ops, sueltos, reclamos] = await Promise.all([
      leer("/operations?select=id,operation_code,client_id,status,description,arrived_at_origin_at,created_at&channel=eq.aereo_blanco&status=in.(en_deposito_origen,en_preparacion)&order=created_at.asc&limit=500"),
      leer(`/operation_packages?select=${BULTO}&operation_id=is.null&client_id=not.is.null&reenviado_at=is.null&order=created_at.asc&limit=1000`),
      leer(`/deposit_claims?select=id,tracking,tracking_norm,client_id,status,note,created_at,resolved_at&or=(status.in.(pendiente,no_encontrado),created_at.gte.${desde})&order=created_at.desc&limit=600`),
    ]);
    const ids = ops.map((o) => o.id);
    const [enVuelo, bultosOp] = await Promise.all([
      enLotes(ids, (l) => `/flight_operations?select=operation_id&operation_id=in.(${l})`),
      enLotes(ids, (l) => `/operation_packages?select=${BULTO}&operation_id=in.(${l})&order=package_number.asc`),
    ]);
    const volando = new Set(enVuelo.map((x) => x.operation_id));
    const enDep = ops.filter((o) => !volando.has(o.id));
    const d = await duenios([...new Set([...enDep.map((o) => o.client_id), ...sueltos.map((b) => b.client_id), ...reclamos.map((r) => r.client_id)].filter(Boolean))]);
    const mio = (cid) => !propio || d.porId[cid]?.vendedor === propio;
    const porCl = {};
    const de = (cid) => (porCl[cid] = porCl[cid] || { id: cid, ...(d.porId[cid] || { codigo: "", nombre: "—", chat: null, vendedor: d.duenio }), ops: [], sueltos: [] });
    enDep.filter((o) => mio(o.client_id)).forEach((o) => de(o.client_id).ops.push({ id: o.id, codigo: o.operation_code, estado: o.status, descripcion: o.description || "", desde: o.arrived_at_origin_at || o.created_at, bultos: bultosOp.filter((b) => b.operation_id === o.id && !b.reenviado_at).map(bulto) }));
    sueltos.filter((b) => mio(b.client_id)).forEach((b) => de(b.client_id).sueltos.push(bulto(b)));
    // Un reclamo = una fila por agente: se muestran juntas, por seguimiento.
    const porTrk = {};
    reclamos.filter((r) => mio(r.client_id)).forEach((r) => {
      const k = `${r.client_id}|${r.tracking_norm}`; const c = d.porId[r.client_id] || {};
      const g = (porTrk[k] = porTrk[k] || { tracking: r.tracking, cliente: r.client_id, clienteNombre: c.nombre || "—", clienteCodigo: c.codigo || "", chat: c.chat || null, nota: r.note || "", creado: r.created_at, estados: [], resuelto: null });
      g.estados.push(r.status); if (r.status === "recibido") g.resuelto = r.resolved_at; if (r.created_at < g.creado) g.creado = r.created_at;
    });
    const lista = Object.values(porTrk).map(({ estados, ...g }) => ({ ...g, estado: estados.includes("recibido") ? "recibido" : estados.includes("pendiente") ? "pendiente" : estados.includes("no_encontrado") ? "no_encontrado" : "cancelado" }));
    return Response.json({ clientes: Object.values(porCl).sort((a, b) => a.nombre.localeCompare(b.nombre)), reclamos: lista, vendedores: propio ? [] : d.vendedores });
  } catch (e) { return Response.json({ error: "No se pudo leer el depósito" }, { status: 500 }); }
}

export async function POST(req) {
  const u = await usuarioConRol(req);
  if (!u) return Response.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const b = await req.json().catch(() => ({}));
    const cliente = String(b.cliente || ""); const tracking = String(b.tracking || "").trim().slice(0, 80); const n = norm(tracking);
    if (!UUID.test(cliente)) return Response.json({ error: "Elegí el cliente" }, { status: 400 });
    if (u.esVendedor) { const d = await duenios([cliente]); if (d.porId[cliente]?.vendedor !== u.id) return Response.json({ error: "Ese cliente no es tuyo" }, { status: 403 }); }
    if (n.length < 6) return Response.json({ error: "El número de seguimiento es muy corto" }, { status: 400 });
    const cola = n.length > 10 ? `like.*${n.slice(-10)}` : `eq.${n}`;

    if (b.accion === "cancelar") {
      const r = await escribir(`/deposit_claims?client_id=eq.${cliente}&tracking_norm=eq.${n}&status=in.(pendiente,no_encontrado)`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "cancelado", resolved_at: new Date().toISOString(), resolved_by: u.id }) });
      return r.ok ? Response.json({ ok: true }) : Response.json({ error: "No se pudo cancelar" }, { status: 500 });
    }
    if (b.accion !== "reclamar") return Response.json({ error: "Acción desconocida" }, { status: 400 });
    const nota = String(b.nota || "").replace(/\s+/g, " ").trim().slice(0, 300);
    // ¿Ya está en el depósito? ¿Ya se reclamó? Se compara por la cola del número.
    const [ya, prev, baja] = await Promise.all([
      leer(`/operation_packages?client_id=eq.${cliente}&national_tracking=ilike.*${n.slice(-8)}*&select=id&limit=1`),
      leer(`/deposit_claims?tracking_norm=${cola}&status=neq.cancelado&select=status&limit=20`),
      leer(`/papelera_bultos?tabla=eq.operation_packages&fila->>national_tracking=ilike.*${n.slice(-10)}*&select=id&limit=1`),
    ]);
    if (ya.length) return Response.json({ error: "Ese bulto ya está registrado a nombre del cliente" }, { status: 409 });
    if (prev.some((c) => c.status === "recibido") || baja.length) return Response.json({ error: "Ese bulto ya fue recibido" }, { status: 409 });
    if (prev.length) return Response.json({ error: "Ese seguimiento ya está reclamado" }, { status: 409 });
    const agentes = (await leer("/agent_signups?status=eq.approved&auth_user_id=not.is.null&recibe_reclamos=is.true&select=auth_user_id,country")).filter((a) => !/estados unidos|usa|united states/i.test(String(a.country || "")));
    if (!agentes.length) return Response.json({ error: "No hay un agente que reciba reclamos" }, { status: 500 });
    const r = await escribir("/deposit_claims", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(agentes.map((a) => ({ tracking, client_id: cliente, agent_id: a.auth_user_id, origin: "China", note: nota || null, created_by: u.id }))) });
    return r.ok ? Response.json({ ok: true }) : Response.json({ error: "No se pudo abrir el reclamo" }, { status: 500 });
  } catch (e) { return Response.json({ error: "No se pudo guardar" }, { status: 500 }); }
}
