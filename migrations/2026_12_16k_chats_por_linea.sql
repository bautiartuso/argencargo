-- Los chats son del número (16/12/2026). La bandeja de cada vendedor muestra las conversaciones de SU
-- WhatsApp, no las del número de otro: el reparto de personas (clientes y fichas, para Seguimiento y
-- Contactos) sigue siendo por dueño, pero los mensajes se leen por la línea por la que pasaron.
create or replace function crm_mis_lineas() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(phone_number_id::text), '{}'::text[]) from crm_numbers where vendedor_id = (select auth.uid());
$$;
grant execute on function crm_mis_lineas() to authenticated, staff;

-- Mensajes: el vendedor lee solo los de su número.
drop policy if exists crm_messages_staff_select on crm_messages;
create policy crm_messages_staff_select on crm_messages for select using (
  (select current_user_role()) in ('admin', 'empleado')
  and ((select not crm_soy_vendedor()) or phone_number_id = any ((select crm_mis_lineas())::text[])));

-- Fichas: las de sus personas (para trabajarlas) y las de los chats de su número, sean de quien sean.
drop policy if exists crm_contacts_staff_select on crm_contacts;
create policy crm_contacts_staff_select on crm_contacts for select using (
  (select current_user_role()) in ('admin', 'empleado')
  and ((select not crm_soy_vendedor()) or coalesce(vendedor_id, (select crm_duenio())) = (select auth.uid()) or phone_number_id = any ((select crm_mis_lineas())::text[])));
drop policy if exists crm_contacts_staff_update on crm_contacts;
create policy crm_contacts_staff_update on crm_contacts for update using (
  (select current_user_role()) in ('admin', 'empleado')
  and ((select not crm_soy_vendedor()) or coalesce(vendedor_id, (select crm_duenio())) = (select auth.uid()) or phone_number_id = any ((select crm_mis_lineas())::text[])));

-- Actividad: lo recibido y lo que está sin contestar se cuenta al dueño del número por el que entró.
create or replace function vendedores_actividad(p_dias integer default 30)
 returns table(vendedor_id uuid, enviados integer, recibidos integer, chats integer, sin_contestar integer, respuesta_min numeric, cotizaciones integer, aceptadas integer, clientes_nuevos integer, dias_activos integer)
 language sql stable security definer set search_path = public as $$
  with d as (select crm_duenio() id, now() - make_interval(days => p_dias) desde),
  k as (select c.id, coalesce(n.vendedor_id, (select id from d)) v, c.last_direction, c.last_msg_at
          from crm_contacts c left join crm_numbers n on n.phone_number_id = c.phone_number_id),
  m as (select x.contact_id, x.direction, x.ts, coalesce(x.sent_by, n.vendedor_id, (select id from d)) de,
               lead(x.direction) over w sig_dir, lead(x.ts) over w sig_ts, lead(coalesce(x.sent_by, n.vendedor_id, (select id from d))) over w sig_de
          from crm_messages x left join crm_numbers n on n.phone_number_id = x.phone_number_id
         where x.ts >= (select desde from d) and not coalesce(x.deleted, false)
        window w as (partition by x.contact_id order by x.ts)),
  env as (select de v, count(*) n, count(distinct contact_id) ch, count(distinct (ts at time zone 'America/Argentina/Buenos_Aires')::date) dias from m where direction = 'out' group by 1),
  rec as (select de v, count(*) n from m where direction = 'in' group by 1),
  resp as (select sig_de v, percentile_cont(0.5) within group (order by extract(epoch from (sig_ts - ts)) / 60) med from m where direction = 'in' and sig_dir = 'out' group by 1),
  sinc as (select v, count(*) n from k where last_direction = 'in' and last_msg_at >= now() - interval '21 days' group by 1),
  cot as (select coalesce(cl.vendedor_id, kk.vendedor_id, (select id from d)) v, count(*) n, count(*) filter (where q.status in ('accepted', 'converted')) ac
            from quotes q left join clients cl on cl.id = q.client_id left join crm_contacts kk on kk.id = q.crm_contact_id
           where q.sent_at >= (select desde from d) group by 1),
  nue as (select coalesce(vendedor_id, (select id from d)) v, count(*) n from clients where created_at >= (select desde from d) group by 1)
  select p.id, coalesce(env.n, 0)::int, coalesce(rec.n, 0)::int, coalesce(env.ch, 0)::int, coalesce(sinc.n, 0)::int, round(resp.med::numeric, 0),
         coalesce(cot.n, 0)::int, coalesce(cot.ac, 0)::int, coalesce(nue.n, 0)::int, coalesce(env.dias, 0)::int
    from profiles p left join env on env.v = p.id left join rec on rec.v = p.id left join resp on resp.v = p.id
    left join sinc on sinc.v = p.id left join cot on cot.v = p.id left join nue on nue.v = p.id
   where p.role::text = 'admin' or (p.role::text = 'empleado' and p.is_vendedor);
$$;
