-- Estadísticas (17/12/2026): un contenedor completo (FCL) no se mide en m³, porque un solo contenedor
-- tapa todo lo demás del gráfico. Sigue contando como contenedor y como envío; su renglón sale con q = 0.
create or replace function public.estadisticas_operativa_v2()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare res jsonb;
begin
  perform public.exigir_equipo();
  with aereo as (
    select to_char(f.dispatched_at at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') d, 'a'::text t,
           coalesce(nullif(btrim(o.origin), ''), 'Sin origen') o,
           case when o.channel::text = 'aereo_negro' then 'B' else 'A' end c,
           coalesce(nullif(btrim(f.international_carrier), ''), 'Sin courier') k,
           cl.client_code cl, btrim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')) nm,
           round(coalesce(fo.weight_kg, 0), 2) q, f.flight_code v, o.operation_code op
      from flights f
      join flight_operations fo on fo.flight_id = f.id
      join operations o on o.id = fo.operation_id
      left join clients cl on cl.id = o.client_id
     where f.dispatched_at is not null and o.status::text <> 'cancelada'
  ), env as (
    select to_char(coalesce(c.departed_at, s.shipped_to_ar_at) at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') d, 'm'::text t,
           initcap(coalesce(nullif(btrim(s.origin), ''), 'Sin origen')) o,
           case when o.channel::text = 'maritimo_blanco' or (o.id is null and s.mercaderia_tipo = 'blanca') then 'lclfcl' else 'integral' end c,
           null::text k,
           cl.client_code cl, coalesce(nullif(btrim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')), ''), s.client_name_snapshot) nm,
           round((select coalesce(sum(p.cbm), 0) from maritime_packages p where p.shipment_id = s.id), 3) q,
           c.code v, coalesce(o.operation_code, s.shipment_code) op
      from maritime_shipments s
      left join maritime_containers c on c.id = s.container_id
      left join operations o on o.id = s.operation_id
      left join clients cl on cl.id = coalesce(o.client_id, s.client_id)
     where coalesce(c.departed_at, s.shipped_to_ar_at) is not null and coalesce(o.status::text, '') <> 'cancelada'
  ), sueltas as (
    select to_char(coalesce(oc.departed_at::timestamptz, oc.etd::timestamptz, o.created_at) at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') d, 'm'::text t,
           initcap(coalesce(nullif(btrim(o.origin), ''), 'Sin origen')) o,
           case when o.channel::text = 'maritimo_blanco' then 'lclfcl' else 'integral' end c,
           null::text k,
           cl.client_code cl, btrim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')) nm,
           case when o.maritime_mode::text = 'fcl' then 0
                else round(coalesce(oc.cbm, (select sum(p.length_cm * p.width_cm * p.height_cm / 1000000.0 * coalesce(p.quantity, 1)) from operation_packages p where p.operation_id = o.id), 0), 3) end q,
           oc.container_number v, o.operation_code op
      from operations o
      left join lateral (select x.cbm, x.departed_at, x.etd, x.container_number from operation_containers x where x.operation_id = o.id order by x.created_at limit 1) oc on true
      left join clients cl on cl.id = o.client_id
     where o.channel::text like 'maritimo%' and o.status::text <> 'cancelada'
       and not exists (select 1 from maritime_shipments s where s.operation_id = o.id)
  ), todo as (select * from aereo union all select * from env union all select * from sueltas)
  select coalesce(jsonb_agg(to_jsonb(todo) || jsonb_build_object('m', left(todo.d, 7))), '[]'::jsonb) into res from todo;
  return res;
end $function$;
