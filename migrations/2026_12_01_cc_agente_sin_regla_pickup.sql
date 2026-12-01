-- Se saca la regla del 28/10/2026 (01/12/2026, pedido de Bautista): el costo del vuelo vuelve a
-- descontarse de la cuenta corriente del agente al despachar, no al pick-up del courier.
-- Las funciones y los triggers quedan (no hacen nada con la bandera apagada), por si se vuelve atrás.
update public.agent_signups set cc_descuenta_al_pickup = false where cc_descuenta_al_pickup;

-- Vuelos ya despachados que estaban esperando el pick-up: se descuentan con la fecha del despacho.
insert into public.agent_account_movements (agent_id, type, amount_usd, description, flight_id, date)
select f.agent_id, 'deduccion', f.total_cost_usd, 'Costo vuelo ' || f.flight_code, f.id,
       (f.dispatched_at at time zone 'America/Argentina/Buenos_Aires')::date
  from public.flights f
 where f.payment_method = 'cuenta_corriente' and f.status in ('despachado', 'recibido')
   and f.dispatched_at is not null and coalesce(f.total_cost_usd, 0) > 0
   and not exists (select 1 from public.agent_account_movements m where m.flight_id = f.id and m.type = 'deduccion');
