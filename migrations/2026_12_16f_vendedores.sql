-- Vendedores (16/12/2026). Cada vendedor maneja un grupo de clientes y cobra comisión sobre la
-- ganancia de las operaciones de ESOS clientes. El dueño es un vendedor más.
--  · clients.vendedor_id / crm_contacts.vendedor_id: de quién es. NULL = del dueño.
--  · vendedor_liquidaciones: la comisión de un mes, congelada al liquidarla, y cuándo se pagó.
alter table profiles add column if not exists nombre text;
alter table clients add column if not exists vendedor_id uuid references profiles(id) on delete set null;
alter table crm_contacts add column if not exists vendedor_id uuid references profiles(id) on delete set null;
create index if not exists clients_vendedor_idx on clients (vendedor_id) where vendedor_id is not null;
create index if not exists crm_contacts_vendedor_idx on crm_contacts (vendedor_id) where vendedor_id is not null;

-- El chat sigue al cliente: si el cliente cambia de vendedor, su ficha del CRM también.
create or replace function clients_vendedor_a_fichas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.vendedor_id is distinct from old.vendedor_id then
    update crm_contacts set vendedor_id = new.vendedor_id where client_id = new.id and vendedor_id is distinct from new.vendedor_id;
  end if;
  return new;
end $$;
drop trigger if exists clients_vendedor_a_fichas on clients;
create trigger clients_vendedor_a_fichas after update of vendedor_id on clients for each row execute function clients_vendedor_a_fichas();

-- Una ficha nueva nace del vendedor de la línea por la que entró; si se ata a un cliente que ya
-- tiene vendedor, toma el del cliente.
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
  return new;
end $$;
drop trigger if exists crm_contacts_vendedor on crm_contacts;
create trigger crm_contacts_vendedor before insert or update of client_id on crm_contacts for each row execute function crm_contacts_vendedor();

create table if not exists vendedor_liquidaciones (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references profiles(id),
  mes text not null check (mes ~ '^\d{4}-\d{2}$'),
  n_ops integer not null default 0,
  ganancia_usd numeric not null default 0,
  pct numeric not null default 0,
  comision_usd numeric not null default 0,
  detalle jsonb,
  liquidada_at timestamptz not null default now(),
  liquidada_por uuid,
  pagada_at timestamptz,
  finance_entry_id uuid,
  unique (vendedor_id, mes)
);
-- Solo la lee y la escribe el servidor (clave de servicio): sin policies.
alter table vendedor_liquidaciones enable row level security;
revoke all on vendedor_liquidaciones from anon, authenticated;
revoke execute on function clients_vendedor_a_fichas() from public, anon, authenticated;
revoke execute on function crm_contacts_vendedor() from public, anon, authenticated;
