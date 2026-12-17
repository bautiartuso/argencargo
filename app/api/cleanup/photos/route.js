// GET /api/cleanup/photos — cron diario que libera espacio del bucket "package-photos".
//
// Tres reglas, se aplican todas:
//   A) La foto se subió hace más de N días (default 90), sin importar el estado de la op.
//   B) La operación se cerró hace más de M días (default 30).
//   C) El archivo está en el storage y ninguna fila de la base lo referencia (huérfano).
//
// Las dos primeras además ponen photo_url en NULL. La tercera es la que más libera: al borrar
// una op o reemplazar una foto, la fila se iba pero el archivo quedaba ocupando lugar para
// siempre. Se le da margen de 2 días para no pisar una foto recién subida cuya fila todavía
// no se escribió.
//
// Config editable desde calc_config:
//   photo_retention_days              (A, default 90)
//   photo_retention_after_close_days  (B, default 30)

const SB_URL = "https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB_SERVICE = process.env.SUPABASE_SERVICE_ROLE;
const BUCKET = "package-photos";
const GRACIA_HUERFANOS_DIAS = 2;

export const maxDuration = 60;

const sb = (path, opts = {}) =>
  fetch(`${SB_URL}${path}`, {
    ...opts,
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", ...(opts.headers || {}) },
  });

const j = async (path) => { const r = await sb(path); return r.ok ? r.json() : []; };

// Todas las filas, de a 1000 (PostgREST corta ahí). Si una página falla, lanza: antes se usaba j()
// y un error se leía como "sin referencias", con riesgo de borrar fotos vivas como huérfanas.
async function todas(path, que) {
  const out = [];
  for (let desde = 0; ; desde += 1000) {
    const r = await sb(path, { headers: { "Range-Unit": "items", Range: `${desde}-${desde + 999}` } });
    if (!r.ok) throw new Error(`no se pudieron leer ${que}: no se borra nada`);
    const filas = await r.json();
    out.push(...filas);
    if (filas.length < 1000) break;
  }
  return out;
}
// Varias fotos por bulto (03/11/2026): photo_urls es la lista completa y photo_url la primera.
const fotosFila = (f) => [...new Set([f.photo_url, ...(Array.isArray(f.photo_urls) ? f.photo_urls : [])].filter(Boolean))];

// .../storage/v1/object/public/package-photos/<PATH> → <PATH>
function storagePath(url) {
  if (!url) return null;
  const m = String(url).match(new RegExp(`/storage/v1/object/public/${BUCKET}/(.+)$`));
  return m ? decodeURIComponent(m[1]) : null;
}

async function borrarDelStorage(paths) {
  const limpios = [...new Set(paths.filter(Boolean))];
  if (limpios.length === 0) return 0;
  // De a 100 por si la lista es larga
  let borrados = 0;
  for (let i = 0; i < limpios.length; i += 100) {
    const lote = limpios.slice(i, i + 100);
    const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: lote }),
    });
    if (r.ok) borrados += lote.length;
    else console.error("[cleanup] storage delete", await r.text());
  }
  return borrados;
}

async function limpiarColumna(tabla, ids) {
  if (!ids.length) return;
  await sb(`/rest/v1/${tabla}?id=in.(${ids.join(",")})`, {
    method: "PATCH",
    // photo_uploaded_at queda: así el admin muestra "Foto eliminada" y no "Foto pendiente" (22/10/2026).
    body: JSON.stringify({ photo_url: null, photo_urls: null }),
  });
}


// Solo el cron de Vercel (Bearer CRON_SECRET) puede disparar esto. Sin el chequeo, cualquiera
// que conociera la URL podia ejecutarlo a voluntad.
function autorizado(req) {
  const auth = req.headers.get("authorization") || "";
  return !!process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`;
}

export async function GET(req) {
  if (!autorizado(req)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!SB_SERVICE) return Response.json({ ok: false, error: "Server no configurado" }, { status: 500 });
  try {
    const cfg = await j(`/rest/v1/calc_config?key=in.(photo_retention_days,photo_retention_after_close_days)&select=key,value`);
    const val = (k, def) => { const r = (Array.isArray(cfg) ? cfg : []).find((x) => x.key === k); const n = parseInt(r?.value); return Number.isFinite(n) && n > 0 ? n : def; };
    const diasSubida = val("photo_retention_days", 90);
    const diasCierre = val("photo_retention_after_close_days", 30);

    const corte = (d) => new Date(Date.now() - d * 86400000).toISOString();
    const aBorrar = [];               // paths del storage
    const porTabla = { operation_packages: [], unassigned_packages: [] };

    // ── A) Fotos subidas hace más de N días
    for (const tabla of ["operation_packages", "unassigned_packages"]) {
      const filas = await j(`/rest/v1/${tabla}?photo_url=not.is.null&photo_uploaded_at=lt.${corte(diasSubida)}&select=id,photo_url,photo_urls`);
      for (const f of filas) { for (const u of fotosFila(f)) aBorrar.push(storagePath(u)); porTabla[tabla].push(f.id); }
    }

    // ── B) Operaciones cerradas hace más de M días
    const ops = await j(`/rest/v1/operations?status=in.(operacion_cerrada,cancelada)&closed_at=lt.${corte(diasCierre)}&select=id`);
    const opIds = ops.map((o) => o.id);
    if (opIds.length) {
      // de a 200 ids por URL, que si no se pasa de largo
      for (let i = 0; i < opIds.length; i += 200) {
        const lote = opIds.slice(i, i + 200);
        const filas = await j(`/rest/v1/operation_packages?operation_id=in.(${lote.join(",")})&photo_url=not.is.null&select=id,photo_url,photo_urls`);
        for (const f of filas) { for (const u of fotosFila(f)) aBorrar.push(storagePath(u)); porTabla.operation_packages.push(f.id); }
      }
    }

    // ── C) Huérfanos: archivos que ninguna fila referencia
    const referencias = new Set();
    // OJO: toda columna que guarde una URL de este bucket tiene que estar acá. flights.dispatch_photo_url
    // (foto del desglose de bultos que sube el agente al despachar, 02/09) no estaba y el cron borró
    // esas fotos como huérfanas a los 2 días (detectado el 07/09/2026).
    for (const [tabla, col] of [
      ["operation_packages", "photo_url"], ["unassigned_packages", "photo_url"],
      ["gi_quote_products", "photo_url"], ["gi_quote_request_products", "photo_url"],
      ["flights", "dispatch_photo_url"],
      ["operation_containers", "bl_url"], // BL de los contenedores FCL (fcl-bl/, 29/10/2026)
      ["forward_requests", "etiqueta_url"], // foto de la etiqueta del reenvío (07/11/2026)
    ]) {
      const filas = await todas(`/rest/v1/${tabla}?${col}=not.is.null&select=${col}&order=id.asc`, `${tabla}.${col}`);
      for (const f of filas) { const p = storagePath(f[col]); if (p) referencias.add(p); }
    }
    // Papelera (02/12/2026): bultos borrados a mano que se guardan una semana por si hay que
    // recuperarlos. Vencida la semana se vacía; mientras tanto sus fotos cuentan como referenciadas.
    await sb(`/rest/v1/papelera_bultos?vence_at=lt.${new Date().toISOString()}`, { method: "DELETE" });
    for (const f of await todas(`/rest/v1/papelera_bultos?select=fila&order=id.asc`, "papelera_bultos")) {
      for (const u of fotosFila(f.fila || {})) { const pth = storagePath(u); if (pth) referencias.add(pth); }
    }
    // Fotos de prueba de baterías / marca de los vuelos (15/11/2026).
    for (const col of ["battery_photo_urls", "brand_photo_urls"]) {
      const filas = await todas(`/rest/v1/flights?${col}=neq.{}&select=${col}&order=id.asc`, `flights.${col}`);
      for (const f of filas) for (const u of (f[col] || [])) { const pth = storagePath(u); if (pth) referencias.add(pth); }
    }
    // Fotos múltiples de los bultos (operation_packages/unassigned_packages.photo_urls, 03/11/2026).
    for (const tabla of ["operation_packages", "unassigned_packages"]) {
      const filas = await todas(`/rest/v1/${tabla}?photo_urls=not.is.null&select=photo_urls&order=id.asc`, `${tabla}.photo_urls`);
      for (const f of filas) for (const u of (f.photo_urls || [])) { const p = storagePath(u); if (p) referencias.add(p); }
    }
    // Fotos múltiples de los productos de las cotizaciones GI (gi_quote_products.photo_urls, 20/10/2026).
    {
      const r = await sb(`/rest/v1/gi_quote_products?photo_urls=not.is.null&select=photo_urls`);
      if (!r.ok) throw new Error("no se pudieron leer las fotos de cotizaciones GI: no se borra nada");
      for (const f of await r.json()) for (const u of (f.photo_urls || [])) { const p = storagePath(u); if (p) referencias.add(p); }
    }
    // Fotos de las cargas marítimas (listas en maritime_shipments.fotos y fotos_mercaderia, desde el
    // 28/09/2026). No estaban acá y el cron las borraba como huérfanas a los 2 días (detectado el
    // 05/10/2026: se perdieron las fotos de Luna). Paginado de a 1000.
    const deMaritimo = new Set();
    for (let desde = 0; ; desde += 1000) {
      // factura_url (21/10/2026): el PDF de la factura del proveedor vive en el mismo bucket.
      let r = await sb(`/rest/v1/maritime_shipments?select=fotos,fotos_mercaderia,factura_url&order=id.asc`, { headers: { "Range-Unit": "items", Range: `${desde}-${desde + 999}` } });
      if (!r.ok) r = await sb(`/rest/v1/maritime_shipments?select=fotos,fotos_mercaderia&order=id.asc`, { headers: { "Range-Unit": "items", Range: `${desde}-${desde + 999}` } });
      if (!r.ok) throw new Error("no se pudieron leer las fotos marítimas: no se borra nada");
      const filas = await r.json();
      for (const f of filas) for (const u of [...(f.fotos || []), ...(f.fotos_mercaderia || []), ...(f.factura_url ? [f.factura_url] : [])]) { const p = storagePath(u); if (p) { referencias.add(p); deMaritimo.add(p); } }
      if (filas.length < 1000) break;
    }
    // Escaneos originales de bultos que ya no existen (operation_package_scans, 24/11/2026): los guarda
    // un trigger cuando se borra un bulto (reempaque). Viven lo mismo que las fotos de un bulto vivo:
    // N días desde que se subieron, o M días desde que cerró la operación. Los vencidos se sacan de la
    // tabla y su archivo cae como huérfano en esta misma corrida.
    let escaneosVencidos = 0;
    {
      const filas = await todas(`/rest/v1/operation_package_scans?select=id,operation_id,photo_urls,photo_uploaded_at,archived_at&order=id.asc`, "operation_package_scans");
      const cerradas = new Set(opIds);
      const idsOps = [...new Set(filas.map((f) => f.operation_id).filter(Boolean))];
      const existen = new Set();
      for (let i = 0; i < idsOps.length; i += 200) {
        const r = await sb(`/rest/v1/operations?id=in.(${idsOps.slice(i, i + 200).join(",")})&select=id`);
        if (!r.ok) throw new Error("no se pudieron leer las operaciones de los escaneos: no se borra nada");
        for (const o of await r.json()) existen.add(o.id);
      }
      const limite = corte(diasSubida);
      const vencidos = [];
      for (const f of filas) {
        const vencio = !existen.has(f.operation_id) || cerradas.has(f.operation_id) || String(f.photo_uploaded_at || f.archived_at || "") < limite;
        if (vencio) { vencidos.push(f.id); continue; }
        for (const u of (f.photo_urls || [])) { const pth = storagePath(u); if (pth) referencias.add(pth); }
      }
      for (let i = 0; i < vencidos.length; i += 200) await sb(`/rest/v1/operation_package_scans?id=in.(${vencidos.slice(i, i + 200).join(",")})`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      escaneosVencidos = vencidos.length;
    }
    // Los que estamos por borrar en A/B ya no cuentan como referencia viva
    // Fotos que también son de una carga marítima (17/12/2026): al recibir el contenedor se copian al
    // bulto de la operación. Cuando al bulto le vence la foto, la fila se limpia igual, pero el archivo
    // queda: lo sigue mostrando el historial de contenedores.
    for (let i = aBorrar.length - 1; i >= 0; i--) if (deMaritimo.has(aBorrar[i])) aBorrar.splice(i, 1);
    for (const p of aBorrar) referencias.delete(p);

    const archivos = await j(`/rest/v1/rpc/listar_objetos_bucket?p_bucket=${BUCKET}`);
    let huerfanos = 0;
    const limiteHuerfano = Date.now() - GRACIA_HUERFANOS_DIAS * 86400000;
    for (const a of (Array.isArray(archivos) ? archivos : [])) {
      if (referencias.has(a.name)) continue;
      // Por las dudas: la carpeta de Marítimos nunca se toma como huérfana.
      if (String(a.name).startsWith("maritimo/")) continue;
      if (new Date(a.created_at).getTime() > limiteHuerfano) continue; // recién subido
      aBorrar.push(a.name);
      huerfanos++;
    }

    // ── E) Legajo (22/10/2026): los PDF se borran a los 180 días de cerrada la op; los reemplazados,
    // apenas ninguna fila viva los usa. La fila queda (sin archivo) para saber que existió.
    let legajoBorrados = 0;
    try {
      const borrarLegajo = async (filas) => {
        const paths = [...new Set(filas.map((f) => f.storage_path).filter(Boolean))];
        for (let i = 0; i < paths.length; i += 100) {
          const r = await fetch(`${SB_URL}/storage/v1/object/legajos`, { method: "DELETE", headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths.slice(i, i + 100) }) });
          if (r.ok) legajoBorrados += Math.min(100, paths.length - i);
        }
        const ids = filas.map((f) => f.id);
        for (let i = 0; i < ids.length; i += 200) await sb(`/rest/v1/legajo_docs?id=in.(${ids.slice(i, i + 200).join(",")})`, { method: "PATCH", body: JSON.stringify({ storage_path: null }) });
      };
      const viejas = await j(`/rest/v1/operations?status=eq.operacion_cerrada&closed_at=lt.${corte(180)}&select=id`);
      const idsV = viejas.map((o) => o.id);
      for (let i = 0; i < idsV.length; i += 200) {
        const filas = await j(`/rest/v1/legajo_docs?operation_id=in.(${idsV.slice(i, i + 200).join(",")})&storage_path=not.is.null&select=id,storage_path`);
        if (filas.length) await borrarLegajo(filas);
      }
      const reemplazados = await j(`/rest/v1/legajo_docs?borrado_at=not.is.null&storage_path=not.is.null&select=id,storage_path`);
      if (reemplazados.length) {
        const vivos = new Set((await j(`/rest/v1/legajo_docs?borrado_at=is.null&storage_path=not.is.null&select=storage_path`)).map((f) => f.storage_path));
        const sueltos = reemplazados.filter((f) => !vivos.has(f.storage_path));
        if (sueltos.length) await borrarLegajo(sueltos);
      }
    } catch (e) { console.error("[cleanup] legajo", e); }

    // ── D) Notificaciones viejas: es la tabla mas grande de la base (30k filas) y nadie
    // relee una notificacion de hace meses. Leidas: 60 dias. Sin leer: 180.
    await sb(`/rest/v1/notifications?read=is.true&created_at=lt.${corte(60)}`, { method: "DELETE" });
    await sb(`/rest/v1/notifications?read=is.false&created_at=lt.${corte(180)}`, { method: "DELETE" });

    const borrados = await borrarDelStorage(aBorrar);
    await limpiarColumna("operation_packages", [...new Set(porTabla.operation_packages)]);
    await limpiarColumna("unassigned_packages", [...new Set(porTabla.unassigned_packages)]);

    return Response.json({
      ok: true,
      borrados_del_storage: borrados,
      por_antiguedad: porTabla.operation_packages.length + porTabla.unassigned_packages.length,
      huerfanos,
      escaneos_vencidos: escaneosVencidos,
      dias_desde_subida: diasSubida,
      dias_desde_cierre: diasCierre,
      legajo_borrados: legajoBorrados,
    });
  } catch (e) {
    console.error("[cleanup] error", e);
    return Response.json({ ok: false, error: e.message }, { status: 500 });
  }
}
