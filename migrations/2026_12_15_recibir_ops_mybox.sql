-- Operaciones que se pasan de MyBox a Argencargo (15/12/2026).
-- La op nace como aéreo courier comercial, lista para retirar, con presupuesto manual
-- (flete = lo vendido en MyBox, impuestos 0) y sin legajo. La llama solo el servidor de MyBox
-- (/api/pasar-argencargo) con la clave de servicio. Ya aplicado por MCP.
alter table public.operations add column if not exists mybox_op_id uuid;
alter table public.operations add column if not exists mybox_code text;
create unique index if not exists operations_mybox_op_id_key on public.operations (mybox_op_id) where mybox_op_id is not null;
-- Sin grant de lectura para clientes ni agentes: son columnas del equipo.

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
    sin_legajo_at, ri_entrega_directa, office_received_at, mybox_op_id, mybox_code, sent_notifications)
  values (v_code, v_cli, 'aereo_blanco', 'entregada', v_origin, nullif(p->>'description',''),
    'manual', v_total, v_total, 0, 0, 0,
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

-- Deshace una recién recibida si MyBox no pudo soltarla (para no dejarla en los dos lados).
create or replace function public.anular_op_de_mybox(p_mybox_op uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid; v_code text;
begin
  select id, operation_code into v_id, v_code from operations
   where mybox_op_id = p_mybox_op and created_at > now() - interval '15 minutes';
  if v_id is null then return jsonb_build_object('ok', false); end if;
  if exists (select 1 from operation_client_payments where operation_id = v_id) then raise exception '% ya tiene cobros', v_code; end if;
  delete from op_communications where operation_id = v_id;
  delete from operation_packages where operation_id = v_id;
  delete from tracking_events where operation_id = v_id;
  delete from operations where id = v_id;
  return jsonb_build_object('ok', true, 'code', v_code);
end $function$;

revoke all on function public.recibir_op_de_mybox(jsonb) from public, anon, authenticated;
revoke all on function public.anular_op_de_mybox(uuid) from public, anon, authenticated;
grant execute on function public.recibir_op_de_mybox(jsonb) to service_role;
grant execute on function public.anular_op_de_mybox(uuid) to service_role;
