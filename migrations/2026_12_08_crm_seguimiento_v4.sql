-- 08/12/2026 — Seguimiento del vendedor (v4): una cola por motivo ("por qué hay que escribirle hoy").
-- Lo que suma la base:
--  1. crm_analisis.extra: lo nuevo que saca la IA de cada chat (si el cliente espera respuesta, en qué
--     se quedó y para qué día, qué se sabe de la persona y qué falta para cotizarle, la objeción).
--  2. client_followups.motivo: por qué se perdió (precio, tiempos, confianza…), para poder contarlo.
--  3. quotes.crm_contact_id: a qué chat se le mandó una cotización. Quien todavía no es cliente no
--     tiene client_id, así que la cotización se ata al chat por el link /presupuesto/<token> que sale
--     en el mensaje (un trigger lo anota solo cada vez que se manda uno).
--  4. crm_personas_v: extra, uq (la última cotización, propia o mandada) y mybox_ops.

alter table public.crm_analisis add column if not exists extra jsonb;
alter table public.client_followups add column if not exists motivo text;

alter table public.quotes add column if not exists crm_contact_id uuid references public.crm_contacts(id) on delete set null;
create index if not exists idx_quotes_crm_contact on public.quotes(crm_contact_id) where crm_contact_id is not null;

update public.quotes q set crm_contact_id = m.contact_id
  from public.crm_messages m
 where q.crm_contact_id is null and q.public_token is not null
   and m.direction = 'out' and m.text like '%/presupuesto/%' and m.text like '%/presupuesto/' || q.public_token || '%';

create or replace function public.crm_msg_cotizacion() returns trigger
 language plpgsql security definer set search_path to 'public' as $$
declare t text;
begin
  if new.direction = 'out' and new.contact_id is not null and new.text is not null and position('/presupuesto/' in new.text) > 0 then
    for t in select (regexp_matches(new.text, '/presupuesto/([A-Za-z0-9_-]{6,})', 'g'))[1] loop
      update public.quotes set crm_contact_id = new.contact_id where public_token = t and crm_contact_id is null;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists crm_msg_cotizacion on public.crm_messages;
create trigger crm_msg_cotizacion after insert on public.crm_messages for each row execute function public.crm_msg_cotizacion();

-- La vista suma tres columnas al final. Se arma sobre la definición vigente para no repetirla acá.
do $$
declare def text; cols text;
begin
  def := pg_get_viewdef('public.crm_personas_v'::regclass, true);
  if position(' AS uq' in def) > 0 then return; end if;
  cols := ', ( SELECT a.extra FROM public.crm_analisis a WHERE a.clave = c.clave) AS extra, '
    || '( SELECT jsonb_build_object(''num'', q.quote_number, ''fecha'', q.created_at, ''vence'', q.expires_at, ''enviada'', q.public_token IS NOT NULL, ''token'', q.public_token, ''total'', q.total_cost, ''fob'', q.total_fob, ''convertida'', q.operation_id IS NOT NULL, ''prod'', q.products -> 0 ->> ''description'', ''n_prod'', CASE WHEN jsonb_typeof(q.products) = ''array'' THEN jsonb_array_length(q.products) ELSE 0 END, ''canal'', COALESCE(q.client_selected_channel, q.channel_name)) '
    || 'FROM public.quotes q WHERE q.created_at > (now() - ''60 days''::interval) AND (q.client_id = c.id OR q.crm_contact_id = c.contact_id) ORDER BY q.created_at DESC LIMIT 1) AS uq, '
    || '( SELECT max(m.operaciones) FROM public.crm_mybox_clientes m WHERE (m.tel10 IS NOT NULL AND m.tel10 IN ("right"(regexp_replace(COALESCE(c.phone, ''''::text), ''[^0-9]''::text, ''''::text, ''g''::text), 10), "right"(regexp_replace(COALESCE(c.whatsapp, ''''::text), ''[^0-9]''::text, ''''::text, ''g''::text), 10))) OR (m.email IS NOT NULL AND m.email = lower(btrim(COALESCE(c.email, ''''::text))))) AS mybox_ops';
  def := regexp_replace(def, '\s+FROM calc c;\s*$', cols || ' FROM calc c');
  if position(' AS uq' in def) = 0 then raise exception 'No se pudieron sumar las columnas a crm_personas_v'; end if;
  execute 'create or replace view public.crm_personas_v as ' || def;
end $$;
revoke all on public.crm_personas_v from anon, authenticated;

-- 5. crm_personas_v.salidas_sin_resp: en cuántos días distintos se le escribió por WhatsApp después de
--    su último mensaje. Sirve para contar los intentos aunque el vendedor escriba desde el celular y
--    no desde el panel (el primero es la respuesta; los siguientes son seguimientos).
do $$
declare def text; col text;
begin
  def := pg_get_viewdef('public.crm_personas_v'::regclass, true);
  if position(' AS salidas_sin_resp' in def) > 0 then return; end if;
  col := ', ( SELECT count(DISTINCT ((m.ts AT TIME ZONE ''America/Argentina/Buenos_Aires''::text))::date) FROM public.crm_messages m WHERE m.contact_id = c.contact_id AND m.direction = ''out''::text AND m.type <> ''reaction''::text AND m.ts > COALESCE(c.last_in_at, ''1970-01-01 00:00:00+00''::timestamp with time zone)) AS salidas_sin_resp';
  def := regexp_replace(def, '\s+FROM calc c;\s*$', col || ' FROM calc c');
  if position(' AS salidas_sin_resp' in def) = 0 then raise exception 'No se pudo sumar salidas_sin_resp a crm_personas_v'; end if;
  execute 'create or replace view public.crm_personas_v as ' || def;
end $$;
revoke all on public.crm_personas_v from anon, authenticated;

-- 6. crm_ficha devuelve también "mybox": cuántas operaciones tiene esa persona en MyBox (null si no es
--    cliente de allá). El vendedor lo ve en la ficha: a esa persona no hay que venderle Argencargo.
do $$
declare def text; nuevo text;
begin
  def := pg_get_functiondef('public.crm_ficha'::regproc);
  if position('''mybox''' in def) > 0 then return; end if;
  nuevo := replace(def, '    ''mensajes'', (select count(*)',
    '    ''mybox'', (select max(m.operaciones) from public.crm_mybox_clientes m
                where (m.tel10 is not null and m.tel10 = right(regexp_replace(coalesce(c.phone, ''''), ''[^0-9]'', '''', ''g''), 10))
                   or (m.email is not null and m.email = (select lower(btrim(coalesce(cl.email, ''''))) from public.clients cl where cl.id = c.client_id))),
    ''mensajes'', (select count(*)');
  if nuevo = def then raise exception 'No se pudo sumar mybox a crm_ficha'; end if;
  execute nuevo;
end $$;
