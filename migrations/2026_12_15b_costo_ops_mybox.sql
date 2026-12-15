-- Operaciones que vienen de MyBox: el costo del bulto viaja con la operación (15/12/2026).
-- MyBox lo saca de su carga y de su gasto; acá queda como flete pagado de la op (a mano, en USD,
-- con la fecha en que se pagó la carga) y así entra al resultado y a la caja. Ya aplicado por MCP.
create or replace function public.recibir_op_de_mybox(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_cli uuid := nullif(p->>'client_id','')::uuid;
  v_mb uuid := nullif(p->>'mybox_op_id','')::uuid;
  v_total numeric := round(coalesce(nullif(p->>'total_usd','')::numeric, 0), 2);
  v_costo numeric := greatest(round(coalesce(nullif(p->>'costo_usd','')::numeric, 0), 2), 0);
  v_costo_fecha date := coalesce(nullif(p->>'costo_fecha','')::date, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
  v_avisar boolean := coalesce(nullif(p->>'avisar','')::boolean, false);
  v_origin text := coalesce(nullif(p->>'origin',''), 'USA');
  v_id uuid; v_code text; max_num int; libre int; b jsonb; i int := 0;
begin
  if v_mb is null then raise exception 'Falta la operación de MyBox'; end if;
  if v_cli is null or not exists (select 1 from clients where id = v_cli) then raise exception 'El cliente no existe en Argencargo'; end if;
  if v_total <= 0 then raise exception 'La operación no tiene importe'; end if;

  select id, operation_code into v_id, v_code from operations where mybox_op_id = v_mb;
  if v_id is not null then return jsonb_build_object('id', v_id, 'code', v_code, 'ya_estaba', true); end if;

  -- Mismo criterio que next_operation_code: el primer número libre.
  select coalesce(max(cast(substring(operation_code from 4) as int)), 0) into max_num
    from operations where operation_code ~ '^AC-\d+$';
  select min(g) into libre from generate_series(1, max_num + 1) g
   where not exists (select 1 from operations o where o.operation_code ~ '^AC-\d+$' and cast(substring(o.operation_code from 4) as int) = g);
  v_code := 'AC-' || lpad(coalesce(libre, 1)::text, 4, '0');

  -- sent_notifications.aviso_manual: el cron de entregas no avisa solo; se avisa desde la op.
  insert into operations (operation_code, client_id, channel, status, origin, description,
    budget_mode, budget_total, budget_flete, budget_taxes, budget_seguro, budget_surcharge,
    cost_flete, cost_flete_method, cost_flete_currency, cost_flete_paid_at,
    sin_legajo_at, ri_entrega_directa, office_received_at, mybox_op_id, mybox_code, sent_notifications)
  values (v_code, v_cli, 'aereo_blanco', 'entregada', v_origin, nullif(p->>'description',''),
    'manual', v_total, v_total, 0, 0, 0,
    v_costo, 'transferencia', 'USD', case when v_costo > 0 then (v_costo_fecha::text || 'T12:00:00-03')::timestamptz end,
    now(), false, now(), v_mb, nullif(p->>'mybox_code',''),
    case when v_avisar then '{}'::jsonb else jsonb_build_object('aviso_manual', true) end)
  returning id into v_id;

  for b in select * from jsonb_array_elements(coalesce(p->'bultos', '[]'::jsonb)) loop
    i := i + 1;
    insert into operation_packages (operation_id, package_number, quantity, gross_weight_kg, national_tracking)
    values (v_id, i, 1, nullif(b->>'kg','')::numeric, nullif(b->>'tracking',''));
  end loop;

  insert into op_communications (operation_id, type, content)
  values (v_id, 'note', '📦 Pasada desde MyBox' || coalesce(' (' || nullif(p->>'mybox_code','') || ')', ''));

  return jsonb_build_object('id', v_id, 'code', v_code);
end $function$;

revoke all on function public.recibir_op_de_mybox(jsonb) from public, anon, authenticated;
grant execute on function public.recibir_op_de_mybox(jsonb) to service_role;
