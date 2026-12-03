-- Baterías marcadas por el agente (03/12/2026): si el agente marca que el vuelo lleva baterías y el
-- vuelo tiene una sola operación, esa operación queda marcada con baterías aunque el cliente no lo
-- haya avisado. Con más de una operación no se sabe de cuál son, así que no se toca nada.
-- Se dispara cuando se marca cost_battery o cuando el vuelo pasa a despachado con la marca puesta;
-- después no vuelve a correr, así un "No" puesto a mano en la operación no se pisa.
-- No toca el presupuesto guardado: se recalcula (solo hacia arriba) al abrir la operación en el admin.
create or replace function public.vuelo_baterias_a_op()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_n int; v_op uuid; v_code text;
begin
  if not coalesce(new.cost_battery, false) then return new; end if;
  if tg_op = 'UPDATE'
     and coalesce(old.cost_battery, false)
     and not (new.status::text = 'despachado' and old.status::text is distinct from 'despachado') then
    return new;
  end if;
  select count(distinct operation_id), (array_agg(operation_id))[1] into v_n, v_op
    from flight_operations where flight_id = new.id and operation_id is not null;
  if v_n is distinct from 1 then return new; end if;
  update operations set has_battery = true
   where id = v_op and coalesce(has_battery, false) = false
     and status::text not in ('entregada', 'operacion_cerrada', 'cancelada')
  returning operation_code into v_code;
  if v_code is null then return new; end if;
  insert into tracking_events (operation_id, title, occurred_at, source, is_visible_to_client)
  values (v_op, 'El agente marcó baterías en el vuelo ' || new.flight_code || ': se marcó en la operación', now(), 'internal', false);
  insert into notifications (user_id, portal, title, body)
  select id, 'admin', '⚡ ' || v_code || ': el agente marcó baterías',
         'El cliente no lo había avisado. Quedó marcado por el vuelo ' || new.flight_code || '; el presupuesto se actualiza al abrir la operación.'
    from profiles where role = 'admin';
  return new;
end;
$function$;

revoke all on function public.vuelo_baterias_a_op() from public, anon, authenticated;

drop trigger if exists trg_vuelo_baterias_a_op on public.flights;
create trigger trg_vuelo_baterias_a_op
  after insert or update of cost_battery, status on public.flights
  for each row execute function vuelo_baterias_a_op();
