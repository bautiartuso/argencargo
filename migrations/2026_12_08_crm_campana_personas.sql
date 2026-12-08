-- 08/12/2026 — Campañas con resultado por persona.
--
-- 1) La etapa automática "cotizó" solo miraba las cotizaciones del cliente vinculado. Un lead al que se
--    le cotiza desde el chat todavía no es cliente: la cotización queda atada a su ficha
--    (quotes.crm_contact_id) y seguía figurando como "hablando", así que Campañas contaba de menos.
-- 2) crm_campana_personas: quién llegó por cada anuncio y en qué quedó (etapa, si espera respuesta,
--    cotizaciones y operaciones posteriores al anuncio). Lo facturado lo ve solo el admin, igual que
--    en crm_campanas. Devuelve también las cuentas para los filtros.

create or replace function public.crm_sync_etapas() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  perform public.exigir_equipo();
  update public.crm_contacts c
     set client_id = cl.id,
         name = coalesce(c.name, nullif(trim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')), ''), cl.company_name),
         updated_at = now()
    from public.clients cl
   where c.client_id is null and length(cl.whatsapp_digitos) >= 10 and right(cl.whatsapp_digitos, 10) = right(c.phone, 10);
  with calc as (
    select c.id,
      case
        when c.client_id is not null and exists (select 1 from public.operations o where o.client_id = c.client_id and o.status <> 'cancelada' and (o.status = 'operacion_cerrada' or o.delivery_completed_at is not null)) then 'importo'
        when c.client_id is not null and exists (select 1 from public.maritime_shipments ms join public.maritime_containers mc on mc.id = ms.container_id where ms.client_id = c.client_id and mc.status = 'arribado') then 'importo'
        when c.client_id is not null and exists (select 1 from public.quotes q where q.client_id = c.client_id) then 'cotizo'
        when exists (select 1 from public.quotes q where q.crm_contact_id = c.id) then 'cotizo'
        when c.last_out_at is not null then 'hablando'
        else 'nuevo' end as nueva
    from public.crm_contacts c where not c.stage_manual
  )
  update public.crm_contacts c set stage = calc.nueva, stage_at = now(), updated_at = now()
    from calc where calc.id = c.id and c.stage is distinct from calc.nueva;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.crm_campana_personas(
  p_desde date, p_hasta date, p_ad text default null, p_filtro text default 'todos', p_limite int default 50, p_salto int default 0
) returns jsonb language sql stable security definer set search_path = public as $$
  with base as (
    select c.id, c.client_id, c.phone, c.stage, c.ad_source_id, c.ad_name, c.ad_headline, c.ad_at,
      c.last_direction, c.last_msg_at, c.last_in_at, c.last_out_at,
      coalesce(c.name, nullif(trim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')), ''), cl.company_name, c.wa_name) as nombre,
      cl.client_code, (cl.id is not null and cl.created_at < c.ad_at) as ya_cliente
    from public.crm_contacts c left join public.clients cl on cl.id = c.client_id
    where (select public.current_user_role()) in ('admin', 'empleado')
      and c.ad_source_id is not null and c.ad_at::date between p_desde and p_hasta
      and (p_ad is null or c.ad_source_id = p_ad)
  ), cuentas as (
    select count(*) as todos,
      count(*) filter (where last_direction = 'in') as esperan,
      count(*) filter (where stage in ('cotizo', 'importo')) as cotizaron,
      count(*) filter (where stage = 'importo') as importaron
    from base
  ), elegidos as (
    select b.*, row_number() over (order by case b.stage when 'importo' then 0 when 'cotizo' then 1 else 2 end, (b.last_direction = 'in') desc, b.ad_at desc) as orden
    from base b
    where case p_filtro when 'esperan' then b.last_direction = 'in' when 'cotizaron' then b.stage in ('cotizo', 'importo') when 'importaron' then b.stage = 'importo' else true end
    order by orden limit least(greatest(coalesce(p_limite, 50), 1), 200) offset greatest(coalesce(p_salto, 0), 0)
  ), filas as (
    select e.orden, e.id, e.client_id, e.nombre, e.phone, e.client_code, e.stage, e.ad_source_id as ad_id, coalesce(e.ad_name, e.ad_headline) as ad_name, e.ad_at,
      e.last_direction, e.last_msg_at, e.last_in_at, e.last_out_at, e.ya_cliente,
      coalesce(q.n, 0) as cotizaciones, q.id as quote_id, q.num as quote_num, q.total as quote_total, q.fecha as quote_fecha,
      coalesce(o.n, 0) as operaciones,
      case when (select public.current_user_role()) = 'admin' then o.facturado end as facturado
    from elegidos e
    left join lateral (
      select count(*) as n, (array_agg(qq.id order by qq.created_at desc))[1] as id, (array_agg(qq.quote_number order by qq.created_at desc))[1] as num,
        (array_agg(qq.total_cost order by qq.created_at desc))[1] as total, max(qq.created_at) as fecha
      from public.quotes qq
      where qq.crm_contact_id = e.id or (e.client_id is not null and qq.client_id = e.client_id and qq.created_at >= e.ad_at)
    ) q on true
    left join lateral (
      select count(*) as n, sum(op.budget_total) filter (where op.status = 'operacion_cerrada') as facturado
      from public.operations op
      where e.client_id is not null and op.client_id = e.client_id and op.status <> 'cancelada' and op.created_at >= e.ad_at
    ) o on true
  )
  select jsonb_build_object(
    'cuentas', (select to_jsonb(cuentas) from cuentas),
    'filas', coalesce((select jsonb_agg(to_jsonb(f) - 'orden' order by f.orden) from filas f), '[]'::jsonb)
  );
$$;
grant execute on function public.crm_campana_personas(date, date, text, text, int, int) to authenticated;
revoke execute on function public.crm_campana_personas(date, date, text, text, int, int) from public, anon;
