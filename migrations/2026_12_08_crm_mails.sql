-- CRM → Mails (08/12/2026): una secuencia de mails a la base de clientes, de a pocos por día.
-- Los textos viven solo en la base (acá va la estructura). Todo se lee y se escribe por
-- /api/crm/mails y el cron /api/cron/crm-mails, con la clave de servicio: las tablas no tienen
-- permisos para el navegador.

create table if not exists public.crm_mail_pasos (
  orden integer primary key check (orden between 1 and 12),
  asunto text not null default '',
  cuerpo text not null default '',
  espera_dias integer not null default 3 check (espera_dias between 0 and 90),
  activo boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.crm_mail_personas (
  client_id uuid primary key references public.clients(id) on delete cascade,
  estado text not null default 'activa' check (estado in ('activa', 'respondio', 'frenada', 'terminada')),
  ultimo_paso integer not null default 0,
  ultimo_at timestamptz,
  primer_at timestamptz not null default now(),
  respondio_at timestamptz,
  respuesta text,
  motivo text
);
create index if not exists idx_crm_mail_personas_estado on public.crm_mail_personas (estado, ultimo_at);

create table if not exists public.crm_mail_envios (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  paso integer not null,
  email text not null,
  enviado_at timestamptz not null default now(),
  ok boolean not null default true,
  error text,
  unique (client_id, paso)
);
create index if not exists idx_crm_mail_envios_fecha on public.crm_mail_envios (enviado_at desc);

alter table public.crm_mail_pasos enable row level security;
alter table public.crm_mail_personas enable row level security;
alter table public.crm_mail_envios enable row level security;
revoke all on public.crm_mail_pasos, public.crm_mail_personas, public.crm_mail_envios from anon, authenticated;

-- A quién se le puede escribir: mail bien formado, sin baja, que no sea del equipo.
create or replace function public.crm_mail_valido(p_email text, p_baja boolean)
returns boolean language sql immutable as $$
  select coalesce(p_baja, false) = false
     and coalesce(p_email, '') ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     and lower(p_email) not like '%@argencargo.com%';
$$;

-- La tanda que toca: primero los que ya vienen en la secuencia y les toca el paso siguiente, después
-- gente nueva (los que ya importaron alguna vez y los registrados más recientes, primero).
-- Antes saca de la secuencia a quien abrió una operación después de recibir el primer mail.
create or replace function public.crm_mail_cola(p_limite integer)
returns table (client_id uuid, email text, nombre text, paso integer, asunto text, cuerpo text)
language plpgsql security definer set search_path = public as $$
begin
  update crm_mail_personas p set estado = 'terminada', motivo = 'importó'
   where p.estado = 'activa'
     and exists (select 1 from operations o where o.client_id = p.client_id and o.created_at > p.primer_at);

  return query
  with cand as (
    select c.id, lower(trim(c.email)) as email, c.first_name, coalesce(p.ultimo_paso, 0) as hecho, p.ultimo_at, c.created_at,
           exists (select 1 from operations o where o.client_id = c.id) as importo
      from clients c
      left join crm_mail_personas p on p.client_id = c.id
     where crm_mail_valido(c.email, c.marketing_opt_out)
       and coalesce(p.estado, 'activa') = 'activa'
       -- quien abrió una operación en los últimos 60 días ya está importando: no entra
       and not exists (select 1 from operations o where o.client_id = c.id and o.created_at > now() - interval '60 days')
  )
  select d.id, d.email, d.first_name, s.orden, s.asunto, s.cuerpo
    from cand d
    join lateral (select x.orden, x.asunto, x.cuerpo, x.espera_dias from crm_mail_pasos x
                   where x.activo and x.orden > d.hecho and trim(x.asunto) <> '' and trim(x.cuerpo) <> ''
                   order by x.orden limit 1) s on true
   where d.ultimo_at is null or d.ultimo_at <= now() - make_interval(days => s.espera_dias) + interval '6 hours'
   order by (d.ultimo_at is null), d.ultimo_at, d.importo desc, d.created_at desc
   limit greatest(0, least(coalesce(p_limite, 0), 500));
end $$;

-- Anota un envío y avanza a la persona. Si el mail rebotó por inválido, la frena.
create or replace function public.crm_mail_registrar(p_client uuid, p_paso integer, p_email text, p_ok boolean, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into crm_mail_envios (client_id, paso, email, ok, error) values (p_client, p_paso, p_email, p_ok, left(p_error, 300))
  on conflict (client_id, paso) do update set email = excluded.email, ok = excluded.ok, error = excluded.error, enviado_at = now();
  if p_ok then
    insert into crm_mail_personas (client_id, ultimo_paso, ultimo_at) values (p_client, p_paso, now())
    on conflict (client_id) do update set ultimo_paso = excluded.ultimo_paso, ultimo_at = now();
  else
    insert into crm_mail_personas (client_id, estado, motivo) values (p_client, 'frenada', 'no se pudo enviar')
    on conflict (client_id) do update set estado = 'frenada', motivo = 'no se pudo enviar';
  end if;
end $$;

-- Respuestas que llegaron a la casilla: [{email, at, texto}]. Marca a la persona como «respondió» (deja de
-- recibir la secuencia) y, si escribió BAJA, la da de baja de las novedades. Devuelve cuántas marcó.
create or replace function public.crm_mail_respuestas(p jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer := 0; r record;
begin
  for r in
    select distinct on (c.id) c.id, (x->>'at')::timestamptz as at, left(x->>'texto', 400) as texto
      from jsonb_array_elements(coalesce(p, '[]'::jsonb)) x
      join clients c on lower(trim(c.email)) = lower(trim(x->>'email'))
      join crm_mail_personas pe on pe.client_id = c.id
     where pe.ultimo_paso > 0 and pe.estado in ('activa', 'terminada') and pe.respondio_at is null
       and (x->>'at')::timestamptz > pe.primer_at
     order by c.id, (x->>'at')::timestamptz
  loop
    update crm_mail_personas set estado = 'respondio', respondio_at = r.at, respuesta = r.texto,
           motivo = case when r.texto ~* '^\W*baja\M' then 'baja' else null end
     where client_id = r.id;
    if r.texto ~* '^\W*baja\M' then update clients set marketing_opt_out = true where id = r.id; end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Los números de la pantalla.
create or replace function public.crm_mail_numeros()
returns jsonb language sql stable security definer set search_path = public as $$
  with hoy as (select (date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires') as desde),
  pasos as (select coalesce(max(orden), 0) as ultimo from crm_mail_pasos where activo and trim(asunto) <> '' and trim(cuerpo) <> '')
  select jsonb_build_object(
    'lista', (select count(*) from clients c where crm_mail_valido(c.email, c.marketing_opt_out)),
    'sin_empezar', (select count(*) from clients c where crm_mail_valido(c.email, c.marketing_opt_out)
                      and not exists (select 1 from crm_mail_personas p where p.client_id = c.id)
                      and not exists (select 1 from operations o where o.client_id = c.id and o.created_at > now() - interval '60 days')),
    'en_curso', (select count(*) from crm_mail_personas p, pasos where p.estado = 'activa' and p.ultimo_paso > 0 and p.ultimo_paso < pasos.ultimo),
    'completaron', (select count(*) from crm_mail_personas p, pasos where p.estado = 'activa' and pasos.ultimo > 0 and p.ultimo_paso >= pasos.ultimo),
    'respondieron', (select count(*) from crm_mail_personas where estado = 'respondio' and motivo is distinct from 'baja'),
    'bajas', (select count(*) from clients where marketing_opt_out),
    'hoy', (select count(*) from crm_mail_envios e, hoy where e.ok and e.enviado_at >= hoy.desde),
    'enviados', (select count(*) from crm_mail_envios where ok),
    'cuenta_hoy', (select count(*) from email_log where ts >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    'cuenta_mes', (select count(*) from email_log where ts >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'),
    'por_paso', (select coalesce(jsonb_object_agg(paso, n), '{}'::jsonb) from (select paso, count(*) n from crm_mail_envios where ok group by paso) t)
  );
$$;

revoke all on function public.crm_mail_cola(integer), public.crm_mail_registrar(uuid, integer, text, boolean, text),
  public.crm_mail_respuestas(jsonb), public.crm_mail_numeros() from public, anon, authenticated;
grant execute on function public.crm_mail_cola(integer), public.crm_mail_registrar(uuid, integer, text, boolean, text),
  public.crm_mail_respuestas(jsonb), public.crm_mail_numeros() to service_role;

-- Arranca pausada: nada sale hasta que la activen desde CRM → Mails.
insert into public.crm_ajustes (clave, valor) values ('mails', '{"activa": false, "tope": 55, "limite": 100, "limite_mes": 3000}'::jsonb)
on conflict (clave) do nothing;
