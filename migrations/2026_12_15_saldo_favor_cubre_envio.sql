-- 15/12/2026 · El saldo a favor también cubre lo que se suma después (envío a domicilio).
-- Caso: una operación lista para retirar queda cubierta entera con saldo a favor; después el cliente
-- elige envío a domicilio y el total sube. Nada volvía a aplicar el saldo que le quedaba (aplicar_saldo_cc
-- solo corre cuando entra un movimiento o la operación pasa a lista, y saltea las que ya están cobradas),
-- así que el envío quedaba como saldo pendiente aunque el cliente tuviera plata a favor.
-- Ahora, cuando cambia el total de una operación lista para retirar:
--   · si sube y el cliente tiene saldo a favor, se aplica a ESA operación hasta cubrir lo que falta;
--   · si después de eso sigue faltando y estaba "cobrada" solo por saldo a favor, deja de estarlo
--     (si no, se cerraba sola al entregar con esa diferencia sin cobrar);
--   · si baja (por ejemplo vuelve de envío a retiro) y quedó aplicado de más, lo que sobra vuelve al
--     saldo a favor del cliente (y de ahí a su otra carga lista sin pagar, si tiene).
create or replace function public.aplicar_saldo_cc_al_cambiar_total()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  saldo numeric; pagos numeric; pendiente numeric; monto numeric; mov_id uuid; mov_amt numeric; resta numeric;
begin
  if new.client_id is null or new.status::text <> 'entregada' then return null; end if;
  select coalesce(sum(p.amount_usd), 0) into pagos from operation_client_payments p where p.operation_id = new.id;
  pendiente := round((coalesce(new.budget_total,0) + coalesce(new.debt_applied_usd,0) - coalesce(new.total_anticipos,0)
                      - coalesce(new.credit_applied_usd,0) - coalesce(new.discount_applied_usd,0) - pagos)::numeric, 2);
  select id, amount_usd into mov_id, mov_amt from client_account_movements where operation_id = new.id and type = 'applied' limit 1;

  if coalesce(new.budget_total,0) > coalesce(old.budget_total,0) and pendiente > 0.01 then
    select coalesce(account_balance_usd, 0) into saldo from clients where id = new.client_id;
    monto := round(least(greatest(coalesce(saldo, 0), 0), pendiente), 2);
    resta := pendiente - monto;
    if monto >= 0.01 then
      update operations
         set credit_applied_usd = coalesce(credit_applied_usd, 0) + monto,
             is_collected = case when resta <= 0.01 then true else is_collected end,
             collection_date = case when resta <= 0.01 then coalesce(collection_date, (now() at time zone 'America/Argentina/Buenos_Aires')::date) else collection_date end
       where id = new.id;
      if mov_id is null then
        insert into client_account_movements(client_id, operation_id, type, amount_usd, description) values (new.client_id, new.id, 'applied', -monto, 'Aplicado a ' || new.operation_code);
      else
        update client_account_movements set amount_usd = coalesce(mov_amt, 0) - monto, description = coalesce(description, '') || ' · saldo a favor ' || to_char(monto, 'FM999999990.00') || ' aplicado' where id = mov_id;
      end if;
    end if;
    -- Sigue faltando y figuraba cobrada sin ningún pago, cubierta entera solo con saldo a favor: vuelve a estar
    -- por cobrar. Las que ya tenían saldo pendiente antes del cambio (cerradas a cuenta corriente) no se tocan.
    if resta > 0.01 and new.is_collected is true and coalesce(new.collected_amount, 0) = 0 and pagos = 0 and coalesce(new.credit_applied_usd, 0) > 0
       and pendiente - (coalesce(new.budget_total,0) - coalesce(old.budget_total,0)) <= 0.01 then
      update operations set is_collected = false, collection_date = null where id = new.id;
    end if;

  elsif coalesce(new.budget_total,0) < coalesce(old.budget_total,0) and pendiente < -0.01
        and coalesce(new.credit_applied_usd, 0) > 0.01 and mov_id is not null and coalesce(mov_amt, 0) < 0 then
    monto := round(least(new.credit_applied_usd, -pendiente, -mov_amt), 2);
    if monto >= 0.01 then
      update operations set credit_applied_usd = credit_applied_usd - monto where id = new.id;
      update client_account_movements set amount_usd = mov_amt + monto, description = coalesce(description, '') || ' · ' || to_char(monto, 'FM999999990.00') || ' devuelto al saldo a favor' where id = mov_id;
      -- Lo devuelto no queda suelto si el cliente tiene otra carga lista sin pagar: va a la más vieja.
      perform public.aplicar_saldo_cc(new.client_id, new.id);
    end if;
  end if;
  return null;
end $function$;

drop trigger if exists trg_aplicar_saldo_al_cambiar_total on public.operations;
create trigger trg_aplicar_saldo_al_cambiar_total
  after update of budget_total on public.operations
  for each row when (new.budget_total is distinct from old.budget_total)
  execute function public.aplicar_saldo_cc_al_cambiar_total();
