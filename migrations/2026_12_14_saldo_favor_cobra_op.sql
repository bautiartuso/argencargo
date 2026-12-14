-- 14/12/2026 · Saldo a favor que cubre toda la operación = operación cobrada.
-- Antes aplicar_saldo_cc descontaba el crédito pero dejaba is_collected en false: la operación quedaba
-- en "Entregadas con saldo pendiente" (como PAGADO), no se cerraba sola y el portal la mostraba con pago
-- pendiente. Ahora, si lo aplicado cubre todo lo que faltaba, la marca cobrada (el cierre lo hace el
-- autocierre de siempre). De paso el saldo pendiente descuenta los anticipos, igual que el admin.
create or replace function public.aplicar_saldo_cc(cid uuid, excluir_op uuid default null::uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  saldo numeric; op_id uuid; op_code text; pendiente numeric; aplicar numeric; mov_id uuid; mov_amt numeric; cubre boolean;
begin
  if cid is null then return; end if;
  select coalesce(account_balance_usd, 0) into saldo from clients where id = cid;
  if saldo is null or abs(saldo) < 0.01 then return; end if;

  -- Regla (11/09/2026): el saldo a favor (o la deuda) va a la operación LISTA PARA RETIRAR
  -- (status entregada) más vieja del cliente con saldo pendiente — la que lleva más tiempo
  -- esperando retiro. Las que todavía están en tránsito no reciben crédito.
  select o.id, o.operation_code,
         round((coalesce(o.budget_total,0) + coalesce(o.debt_applied_usd,0) - coalesce(o.total_anticipos,0) - coalesce(o.credit_applied_usd,0) - coalesce(o.discount_applied_usd,0)
               - coalesce((select sum(p.amount_usd) from operation_client_payments p where p.operation_id = o.id), 0))::numeric, 2)
    into op_id, op_code, pendiente
    from operations o
   where o.client_id = cid
     and o.status::text = 'entregada'
     and o.is_collected is not true
     and coalesce(o.budget_total, 0) > 0
     and (excluir_op is null or o.id <> excluir_op)
     and (coalesce(o.budget_total,0) + coalesce(o.debt_applied_usd,0) - coalesce(o.total_anticipos,0) - coalesce(o.credit_applied_usd,0) - coalesce(o.discount_applied_usd,0)
          - coalesce((select sum(p.amount_usd) from operation_client_payments p where p.operation_id = o.id), 0)) > 0.01
   order by coalesce(o.delivery_ready_at, o.closed_at, o.created_at) asc
   limit 1;
  if op_id is null then return; end if;

  select id, amount_usd into mov_id, mov_amt from client_account_movements where operation_id = op_id and type = 'applied' limit 1;

  if saldo < 0 then
    aplicar := round(abs(saldo), 2);
    update operations set debt_applied_usd = coalesce(debt_applied_usd, 0) + aplicar where id = op_id;
    if mov_id is null then
      insert into client_account_movements(client_id, operation_id, type, amount_usd, description) values (cid, op_id, 'applied', aplicar, 'Deuda cancelada en ' || op_code);
    else
      update client_account_movements set amount_usd = coalesce(mov_amt, 0) + aplicar, description = coalesce(description, '') || ' · deuda ' || to_char(aplicar, 'FM999999990.00') || ' aplicada' where id = mov_id;
    end if;
  else
    aplicar := round(least(saldo, pendiente), 2);
    if aplicar < 0.01 then return; end if;
    -- Cubre todo lo que faltaba: la operación queda cobrada.
    cubre := aplicar >= pendiente - 0.01;
    update operations
       set credit_applied_usd = coalesce(credit_applied_usd, 0) + aplicar,
           is_collected = case when cubre then true else is_collected end,
           collection_date = case when cubre then coalesce(collection_date, (now() at time zone 'America/Argentina/Buenos_Aires')::date) else collection_date end
     where id = op_id;
    if mov_id is null then
      insert into client_account_movements(client_id, operation_id, type, amount_usd, description) values (cid, op_id, 'applied', -aplicar, 'Aplicado a ' || op_code);
    else
      update client_account_movements set amount_usd = coalesce(mov_amt, 0) - aplicar, description = coalesce(description, '') || ' · saldo a favor ' || to_char(aplicar, 'FM999999990.00') || ' aplicado' where id = mov_id;
    end if;
  end if;
end $function$;
