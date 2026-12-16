-- Vendedores «pro» (16/12/2026): quién mandó cada mensaje desde el CRM, la actividad de cada vendedor
-- y el informe que arma la IA con sus chats.
alter table crm_messages add column if not exists sent_by uuid references profiles(id) on delete set null;
create index if not exists crm_messages_ts_idx on crm_messages (ts);

-- Informe de la IA por vendedor (se guarda cada uno; la pantalla muestra el último). Solo servidor.
create table if not exists vendedor_informes (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references profiles(id) on delete cascade,
  desde timestamptz not null, hasta timestamptz not null,
  n_chats int not null default 0, n_mensajes int not null default 0,
  informe jsonb not null, modelo text, created_at timestamptz not null default now());
create index if not exists vendedor_informes_idx on vendedor_informes (vendedor_id, created_at desc);
alter table vendedor_informes enable row level security;
revoke all on vendedor_informes from anon, authenticated;

-- Actividad por vendedor en los últimos p_dias. Un mensaje enviado es de quien lo mandó desde el CRM
-- o, si salió del teléfono, del vendedor de ese número. Un chat es del vendedor de su cliente (o de su ficha).
create or replace function vendedores_actividad(p_dias int default 30)
returns table(vendedor_id uuid, enviados int, recibidos int, chats int, sin_contestar int, respuesta_min numeric, cotizaciones int, aceptadas int, clientes_nuevos int, dias_activos int)
language sql stable security definer set search_path = public as $$
  with d as (select crm_duenio() id, now() - make_interval(days => p_dias) desde),
  k as (select c.id, coalesce(cl.vendedor_id, c.vendedor_id, (select id from d)) v, c.last_direction, c.last_msg_at
          from crm_contacts c left join clients cl on cl.id = c.client_id),
  m as (select x.contact_id, x.direction, x.ts, coalesce(x.sent_by, n.vendedor_id, (select id from d)) de,
               lead(x.direction) over w sig_dir, lead(x.ts) over w sig_ts, lead(coalesce(x.sent_by, n.vendedor_id, (select id from d))) over w sig_de
          from crm_messages x left join crm_numbers n on n.phone_number_id = x.phone_number_id
         where x.ts >= (select desde from d) and not coalesce(x.deleted, false)
        window w as (partition by x.contact_id order by x.ts)),
  env as (select de v, count(*) n, count(distinct contact_id) ch, count(distinct (ts at time zone 'America/Argentina/Buenos_Aires')::date) dias from m where direction = 'out' group by 1),
  rec as (select k.v, count(*) n from m join k on k.id = m.contact_id where m.direction = 'in' group by 1),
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
revoke execute on function vendedores_actividad(int) from public, anon, authenticated;
