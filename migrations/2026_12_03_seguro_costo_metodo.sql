-- Costo de seguro por operación (03/12/2026): cómo se compensó al cliente.
--   contado = salió plata (va al libro diario en la fecha de pago)
--   cuenta  = se le acreditó en la cuenta corriente (saldo a favor; no sale plata)
alter table public.operations
  add column if not exists cost_seguro_method text check (cost_seguro_method in ('contado','cuenta')),
  add column if not exists cost_seguro_nota text;
-- Son costos: solo los lee el equipo (rol staff), no los clientes.
revoke select (cost_seguro_method, cost_seguro_nota) on public.operations from anon, authenticated;
grant select, insert, update (cost_seguro_method, cost_seguro_nota) on public.operations to staff;
