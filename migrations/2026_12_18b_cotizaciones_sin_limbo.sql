-- Cotizaciones que quedaban «en el limbo» (18/12/2026).
-- 1) Al mandar el link por un chat, la cotización pasa a ser del vendedor de ese chat también en
--    quotes.vendedor_id (antes quedaba el usuario que la armó: si la armaba uno y el chat era de otro,
--    no le aparecía a ninguno de los dos como propia).
-- 2) La ficha de un chat sin cliente lista las cotizaciones atadas al chat (antes solo por cliente).
create or replace function public.crm_msg_cotizacion() returns trigger
 language plpgsql security definer set search_path to 'public' as $$
declare t text; v uuid;
begin
  if new.direction = 'out' and new.contact_id is not null and new.text is not null and position('/presupuesto/' in new.text) > 0 then
    select coalesce(k.vendedor_id, crm_duenio()) into v from public.crm_contacts k where k.id = new.contact_id;
    for t in select (regexp_matches(new.text, '/presupuesto/([A-Za-z0-9_-]{6,})', 'g'))[1] loop
      update public.quotes set crm_contact_id = new.contact_id, vendedor_id = case when client_id is null then coalesce(v, vendedor_id) else vendedor_id end
       where public_token = t and crm_contact_id is null;
    end loop;
  end if;
  return new;
end $$;

do $$
declare def text; viejo text := 'from public.quotes q where q.client_id = c.client_id)'; nuevo text := 'from public.quotes q where q.client_id = c.client_id or q.crm_contact_id = p_contact_id)';
begin
  def := pg_get_functiondef('public.crm_ficha_todo(uuid)'::regprocedure);
  if position(nuevo in def) > 0 then return; end if;
  if position(viejo in def) = 0 then raise exception 'crm_ficha_todo: no se encontró la lista de cotizaciones'; end if;
  execute replace(def, viejo, nuevo);
end $$;
