-- 23/12/2026: una operación del aéreo courier de un responsable inscripto no se cierra sola al
-- entregarla estando paga: espera a que se decida si se le factura (factura emitida, o marcada
-- "no se factura" en cs_settings.facturas_omitidas). Misma regla que lib/factura-decision.js.
-- Ya aplicada en la base.
create or replace function public.auto_close_on_delivery()
 returns trigger
 language plpgsql
 security definer
 set search_path = public
as $function$
begin
  -- Pedido 08/09/2026: al marcar la entrega completada, si la op ya está cobrada al 100 %
  -- (is_collected) se cierra sola. Si no está paga, queda en "entregada" hasta que se cobre.
  if new.delivery_completed_at is not null and old.delivery_completed_at is null
     and new.is_collected = true and new.status::text = 'entregada' then
    if new.channel::text = 'aereo_blanco' and coalesce(new.service_type, '') <> 'gestion_integral'
       and new.retenida_at is null and new.liberada_rg_at is null and new.sin_legajo_at is null
       and exists (select 1 from clients c where c.id = new.client_id and c.tax_condition::text = 'responsable_inscripto')
       and not exists (select 1 from invoices i where i.operation_id = new.id and i.status = 'emitida' and coalesce(i.tipo_cbte, 11) <> 13)
       and not exists (select 1 from cs_settings s where s.key = 'facturas_omitidas' and jsonb_typeof(s.value) = 'array' and s.value ? new.id::text)
    then
      return new;
    end if;
    new.status := 'operacion_cerrada';
    new.closed_at := coalesce(new.closed_at, now());
    new.delivered_at := coalesce(new.delivered_at, new.delivery_completed_at);
    new.auto_closed_at := now();
  end if;
  return new;
end $function$;
