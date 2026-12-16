-- CRM con varios números (16/12/2026). Cada vendedor conecta su WhatsApp: una "línea" es una fila de
-- crm_numbers. Cada chat queda atado a la línea por la que entró y cada mensaje guarda por cuál pasó,
-- así un número nuevo no se mezcla con el que ya estaba ni le cambia por dónde salen los envíos.
alter table crm_numbers add column if not exists vendedor_id uuid references profiles(id) on delete set null;
alter table crm_contacts add column if not exists phone_number_id text;
alter table crm_messages add column if not exists phone_number_id text;

-- Todo lo guardado hasta hoy entró por la única línea que había.
update crm_contacts set phone_number_id = (select phone_number_id from crm_numbers order by connected_at limit 1) where phone_number_id is null;
update crm_messages set phone_number_id = (select phone_number_id from crm_numbers order by connected_at limit 1) where phone_number_id is null;
-- Esa línea es la del dueño.
update crm_numbers set vendedor_id = (select id from profiles where role = 'admin' order by created_at limit 1) where vendedor_id is null;

create index if not exists crm_contacts_linea_idx on crm_contacts (phone_number_id, last_msg_at desc nulls last);
