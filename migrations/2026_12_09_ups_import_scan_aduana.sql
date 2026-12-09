-- UPS: "Import Scan" en Argentina = la carga ya está en aduana (09/12/2026).
-- Antes toda llegada pasaba por "arribo_argentina" y recién a las 4 horas iba a "en_aduana".
-- Con UPS el primer movimiento en Buenos Aires es el escaneo de importación, que ya es aduana:
-- la operación pasa a en_aduana en la misma corrida. El resto de la función queda igual.
CREATE OR REPLACE FUNCTION public.auto_update_op_statuses()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE operations o SET status = 'en_transito'
  WHERE o.status IN ('pendiente','en_preparacion','en_deposito_origen')
    AND o.international_tracking IS NOT NULL AND o.international_carrier IS NOT NULL
    AND EXISTS (SELECT 1 FROM tracking_events te WHERE te.operation_id = o.id AND te.source IN ('dhl','fedex','ups','ups_manual'));

  WITH arg_arrivals AS (
    SELECT DISTINCT ON (te.operation_id) te.operation_id, te.occurred_at
    FROM tracking_events te JOIN operations o ON o.id = te.operation_id
    WHERE o.status = 'en_transito'
      AND (te.location ILIKE '%argentin%' OR te.location ILIKE '%buenos aires%' OR te.location ILIKE '%ezeiza%'
        OR te.location ~* '(^|[^a-z]), ?ar($|[^a-z])' OR te.location ILIKE '%(ar)%' OR te.location ILIKE '%, ba, ar%' OR te.location ILIKE '%aep%')
      AND NOT (
        coalesce(te.description,'') ILIKE '%customs clearance status updated%'
        OR coalesce(te.description,'') ILIKE '%customs clearance process may start%'
        OR coalesce(te.description,'') ILIKE '%may start while the shipment is in transit%'
        -- Mismo aviso de DHL en castellano (texto del courier o título del cliente).
        OR coalesce(te.courier_text, te.title, '') ILIKE '%despacho%actualizad%'
        OR coalesce(te.courier_text, te.title, '') ILIKE '%actualizaci%n del estado%despacho%'
        OR coalesce(te.courier_text, te.title, '') ILIKE '%puede comenzar mientras%'
      )
    ORDER BY te.operation_id, te.occurred_at ASC
  )
  UPDATE operations SET status = 'arribo_argentina', arrived_in_argentina_at = arg_arrivals.occurred_at
    FROM arg_arrivals WHERE operations.id = arg_arrivals.operation_id AND operations.arrived_in_argentina_at IS NULL;

  -- UPS: escaneo de importación en Argentina → en aduana sin esperar las 4 horas.
  UPDATE operations o SET status = 'en_aduana'
    WHERE o.status = 'arribo_argentina'
      AND EXISTS (
        SELECT 1 FROM tracking_events te
        WHERE te.operation_id = o.id AND te.source IN ('ups','ups_manual')
          AND (te.status_code = 'IP'
            OR concat_ws(' ', te.courier_text, te.title, te.description) ~* '(import scan|escaneo de importaci|exploraci.n de importaci)')
          AND (te.location ILIKE '%argentin%' OR te.location ILIKE '%buenos aires%' OR te.location ILIKE '%ezeiza%'
            OR te.location ~* '(^|[^a-z]), ?ar($|[^a-z])')
      );

  UPDATE operations SET status = 'en_aduana'
    WHERE status = 'arribo_argentina' AND arrived_in_argentina_at IS NOT NULL AND arrived_in_argentina_at < NOW() - INTERVAL '4 hours';

  WITH deliveries AS (
    SELECT te.operation_id, MIN(te.occurred_at) AS delivered_at
    FROM tracking_events te JOIN operations o ON o.id = te.operation_id
    WHERE o.status IN ('en_transito','arribo_argentina','en_aduana')
      AND o.delivered_at IS NULL
      AND (
        (te.source = 'dhl' AND te.status_code = 'delivered')
        OR (te.source = 'fedex' AND te.status_code = 'DL')
        OR (te.source = 'ups' AND te.status_code IN ('KB','FS','D'))
        OR (te.source IN ('ups','ups_manual') AND coalesce(te.courier_text, te.title, '') ~* '^\s*(delivered|entregad[oa])\s*\.?\s*$')
      )
    GROUP BY te.operation_id
  )
  UPDATE operations SET status = 'entregada', delivered_at = deliveries.delivered_at
    FROM deliveries WHERE operations.id = deliveries.operation_id;
END;
$function$;
