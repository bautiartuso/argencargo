-- Alcance del vendedor (16/12/2026, segunda vuelta).
-- 1) Quien se registra solo en el portal sin haber hablado antes queda del vendedor elegido en
--    crm_ajustes.vendedor_registros; si ya tenía chat, del vendedor de ese chat. Lo que carga la
--    oficina queda del dueño y lo que carga un vendedor, suyo.
-- 2) Un vendedor lee y toca solo clientes, operaciones, pagos internacionales y cotizaciones suyos.
-- 3) Con qué medio se pagó cada liquidación.
alter table vendedor_liquidaciones add column if not exists medio text;
alter table quotes add column if not exists vendedor_id uuid references profiles(id) on delete set null;

create or replace function clients_vendedor_alta() returns trigger language plpgsql security definer set search_path = public as $$
declare rol text; v uuid; k record;
begin
  if new.vendedor_id is not null then return new; end if;
  if crm_soy_vendedor() then new.vendedor_id := auth.uid(); return new; end if;
  -- Solo el alta que hace la propia persona con su cuenta (el registro del portal). Lo que crean la
  -- oficina, GI o una ruta del servidor queda del dueño.
  if auth.uid() is null or new.auth_user_id is distinct from auth.uid() or new.gi_partner_id is not null then return new; end if;
  rol := current_user_role();
  if rol in ('admin', 'empleado') then return new; end if;
  select c.id, c.vendedor_id into k from crm_contacts c where c.phone = crm_norm_tel(new.whatsapp) limit 1;
  if found then new.vendedor_id := k.vendedor_id; return new; end if;
  select (a.valor #>> '{}')::uuid into v from crm_ajustes a where a.clave = 'vendedor_registros';
  if v is not null and exists (select 1 from profiles p where p.id = v and p.role::text = 'empleado' and p.is_vendedor) then new.vendedor_id := v; end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists clients_vendedor_alta on clients;
create trigger clients_vendedor_alta before insert on clients for each row execute function clients_vendedor_alta();

create or replace function quotes_vendedor() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.vendedor_id is null and crm_soy_vendedor() then new.vendedor_id := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists quotes_vendedor on quotes;
create trigger quotes_vendedor before insert on quotes for each row execute function quotes_vendedor();

create or replace function crm_cliente_mio(p_client uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select vendedor_id from clients where id = p_client), crm_duenio()) = auth.uid();
$$;
create or replace function crm_cotizacion_mia(p_client uuid, p_contact uuid, p_creador uuid) returns boolean language sql stable security definer set search_path = public as $$
  select case when p_client is not null then coalesce((select vendedor_id from clients where id = p_client), crm_duenio())
              when p_contact is not null then coalesce((select vendedor_id from crm_contacts where id = p_contact), crm_duenio())
              else coalesce(p_creador, crm_duenio()) end = auth.uid();
$$;
grant execute on function crm_cliente_mio(uuid), crm_cotizacion_mia(uuid, uuid, uuid) to authenticated, staff;

drop policy if exists emp_cl_sel on clients;
create policy emp_cl_sel on clients for select using ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or coalesce(vendedor_id, (select crm_duenio())) = (select auth.uid())));
drop policy if exists emp_cl_upd on clients;
create policy emp_cl_upd on clients for update using ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or coalesce(vendedor_id, (select crm_duenio())) = (select auth.uid())));
drop policy if exists emp_op_sel on operations;
create policy emp_op_sel on operations for select using ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or crm_cliente_mio(client_id)));
drop policy if exists emp_op_upd on operations;
create policy emp_op_upd on operations for update using ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or crm_cliente_mio(client_id)));
drop policy if exists emp_payment_management_all on payment_management;
create policy emp_payment_management_all on payment_management for all
  using ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or crm_cliente_mio(client_id)))
  with check ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or crm_cliente_mio(client_id)));
drop policy if exists emp_quotes_all on quotes;
create policy emp_quotes_all on quotes for all
  using ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or crm_cotizacion_mia(client_id, crm_contact_id, vendedor_id)))
  with check ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or crm_cotizacion_mia(client_id, crm_contact_id, vendedor_id)));

-- Los cobros de un pago internacional: el vendedor, solo los de sus pagos (payment_management ya filtra).
drop policy if exists pm_cobros_emp_all on payment_management_cobros;
create policy pm_cobros_emp_all on payment_management_cobros for all
  using ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or payment_management_id in (select id from payment_management)))
  with check ((select current_user_role()) = 'empleado' and ((select not crm_soy_vendedor()) or payment_management_id in (select id from payment_management)));
