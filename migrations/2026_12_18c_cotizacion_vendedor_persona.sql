-- Regla del dueño (18/12/2026): si un vendedor arma la cotización y se manda por un chat del dueño a
-- alguien que todavía no tiene ninguna operación, esa persona (ficha y cliente) pasa a ese vendedor y la
-- cotización sigue siendo suya. Si la persona ya tiene operaciones, o es de otro vendedor, no cambia de
-- manos y la cotización queda del dueño de la persona.
create or replace function public.crm_msg_cotizacion() returns trigger
 language plpgsql security definer set search_path to 'public' as $$
declare t text; k record; q record; duenio uuid; con_ops boolean;
begin
  if new.direction = 'out' and new.contact_id is not null and new.text is not null and position('/presupuesto/' in new.text) > 0 then
    duenio := crm_duenio();
    select c.id, c.client_id, coalesce(c.vendedor_id, duenio) as vend into k from public.crm_contacts c where c.id = new.contact_id;
    if not found then return new; end if;
    for t in select (regexp_matches(new.text, '/presupuesto/([A-Za-z0-9_-]{6,})', 'g'))[1] loop
      select id, vendedor_id, client_id into q from public.quotes where public_token = t and crm_contact_id is null limit 1;
      if not found then continue; end if;
      con_ops := k.client_id is not null and (
        exists (select 1 from public.operations o where o.client_id = k.client_id)
        or exists (select 1 from public.maritime_shipments m where m.client_id = k.client_id)
        or exists (select 1 from public.payment_management p where p.client_id = k.client_id)
        or exists (select 1 from public.operation_packages b where b.client_id = k.client_id));
      if q.vendedor_id is not null and q.vendedor_id <> k.vend and k.vend = duenio and not con_ops
         and exists (select 1 from public.profiles p where p.id = q.vendedor_id and p.role::text = 'empleado' and p.is_vendedor) then
        if k.client_id is not null then update public.clients set vendedor_id = q.vendedor_id where id = k.client_id; end if;
        update public.crm_contacts set vendedor_id = q.vendedor_id where id = k.id;
        update public.quotes set crm_contact_id = new.contact_id where id = q.id;
        k.vend := q.vendedor_id;
      else
        update public.quotes set crm_contact_id = new.contact_id, vendedor_id = case when client_id is null then k.vend else vendedor_id end where id = q.id;
      end if;
    end loop;
  end if;
  return new;
exception when others then
  return new;
end $$;
