-- CRM por vendedor (16/12/2026). Un vendedor (empleado con is_vendedor) ve solo lo suyo: sus chats,
-- sus contactos y su seguimiento. El dueño y el empleado común siguen viendo todo.
-- De quién es cada persona: el vendedor de su cliente; si no tiene, el de su ficha; si no, del dueño.
create or replace function crm_duenio() returns uuid language sql stable security definer set search_path = public as $$
  select id from profiles where role = 'admin' order by created_at limit 1;
$$;
create or replace function crm_soy_vendedor() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.role::text = 'empleado' and p.is_vendedor from profiles p where p.id = (select auth.uid())), false);
$$;
grant execute on function crm_duenio(), crm_soy_vendedor() to authenticated, staff;

-- Fichas y mensajes: la policy de lectura y la de edición suman el recorte.
drop policy if exists crm_contacts_staff_select on crm_contacts;
create policy crm_contacts_staff_select on crm_contacts for select using (
  (select current_user_role()) in ('admin', 'empleado')
  and ((select not crm_soy_vendedor()) or coalesce(vendedor_id, (select crm_duenio())) = (select auth.uid())));
drop policy if exists crm_contacts_staff_update on crm_contacts;
create policy crm_contacts_staff_update on crm_contacts for update using (
  (select current_user_role()) in ('admin', 'empleado')
  and ((select not crm_soy_vendedor()) or coalesce(vendedor_id, (select crm_duenio())) = (select auth.uid())));
drop policy if exists crm_messages_staff_select on crm_messages;
create policy crm_messages_staff_select on crm_messages for select using (
  (select current_user_role()) in ('admin', 'empleado')
  and ((select not crm_soy_vendedor()) or exists (
    select 1 from crm_contacts c where c.id = crm_messages.contact_id and coalesce(c.vendedor_id, (select crm_duenio())) = (select auth.uid()))));

-- Seguimiento y Contactos salen de crm_personas().
create or replace function crm_personas() returns setof crm_personas_v language sql stable security definer set search_path = public as $$
  select v.* from public.crm_personas_v v
    left join public.clients cl on v.clave like 'c:%' and cl.id = v.id
    left join public.crm_contacts k on k.id = v.contact_id
   where (select public.current_user_role()) in ('admin', 'empleado')
     and ((select not public.crm_soy_vendedor()) or coalesce(cl.vendedor_id, k.vendedor_id, (select public.crm_duenio())) = (select auth.uid()));
$$;

-- La ficha: la función de siempre pasa a ser interna y la que se llama desde la pantalla revisa de quién es.
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'crm_ficha_todo') then
    alter function crm_ficha(uuid) rename to crm_ficha_todo;
  end if;
end $$;
revoke execute on function crm_ficha_todo(uuid) from public, anon, authenticated, staff;
create or replace function crm_ficha(p_contact_id uuid) returns json language sql security definer set search_path = public as $$
  select case when (select not public.crm_soy_vendedor())
      or (select coalesce(cl.vendedor_id, k.vendedor_id, public.crm_duenio()) from public.crm_contacts k left join public.clients cl on cl.id = k.client_id where k.id = p_contact_id) = (select auth.uid())
    then public.crm_ficha_todo(p_contact_id) end;
$$;
grant execute on function crm_ficha(uuid) to authenticated, staff;

-- Una ficha que crea un vendedor a mano y no es de un cliente con vendedor ni entró por una línea, es suya.
create or replace function crm_contacts_vendedor() returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if new.client_id is not null and (tg_op = 'INSERT' or new.client_id is distinct from old.client_id) then
    select vendedor_id into v from clients where id = new.client_id;
    if v is not null then new.vendedor_id := v; end if;
  end if;
  if tg_op = 'INSERT' and new.vendedor_id is null and new.phone_number_id is not null then
    select vendedor_id into new.vendedor_id from crm_numbers where phone_number_id = new.phone_number_id;
  end if;
  if tg_op = 'INSERT' and new.vendedor_id is null and crm_soy_vendedor() then new.vendedor_id := auth.uid(); end if;
  return new;
end $$;
