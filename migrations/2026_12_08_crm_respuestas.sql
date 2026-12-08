-- CRM → Respuestas: guion de primer contacto y preguntas frecuentes.
-- El contenido (preguntas y respuestas) vive solo en la base: acá va la estructura.

create table if not exists public.crm_respuestas (
  id uuid primary key default gen_random_uuid(),
  categoria text,
  pregunta text not null,
  respuesta text,
  nota text,
  claves text,
  estado text not null default 'publicada' check (estado in ('pendiente', 'publicada', 'archivada')),
  orden integer not null default 0,
  usos integer not null default 0,
  preguntada_por uuid,
  preguntada_at timestamptz,
  respondida_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_crm_respuestas_estado on public.crm_respuestas (estado, categoria, orden);

alter table public.crm_respuestas enable row level security;

revoke all on public.crm_respuestas from anon;
grant select, insert, update, delete on public.crm_respuestas to authenticated;

drop policy if exists crm_respuestas_leer on public.crm_respuestas;
create policy crm_respuestas_leer on public.crm_respuestas for select to authenticated
  using ((select public.current_user_role()) = any (array['admin', 'empleado']));

-- El equipo solo puede dejar una pregunta sin respuesta; publicar es del dueño.
drop policy if exists crm_respuestas_preguntar on public.crm_respuestas;
create policy crm_respuestas_preguntar on public.crm_respuestas for insert to authenticated
  with check (
    (select public.current_user_role()) = 'admin'
    or ((select public.current_user_role()) = 'empleado' and estado = 'pendiente' and respuesta is null)
  );

drop policy if exists crm_respuestas_editar on public.crm_respuestas;
create policy crm_respuestas_editar on public.crm_respuestas for update to authenticated
  using ((select public.current_user_role()) = 'admin')
  with check ((select public.current_user_role()) = 'admin');

drop policy if exists crm_respuestas_borrar on public.crm_respuestas;
create policy crm_respuestas_borrar on public.crm_respuestas for delete to authenticated
  using ((select public.current_user_role()) = 'admin');

-- Suma un uso cada vez que alguien copia una respuesta (ordena las más usadas arriba).
create or replace function public.crm_respuesta_usada(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  perform public.exigir_equipo();
  update public.crm_respuestas set usos = usos + 1 where id = p_id and estado = 'publicada';
end $$;

revoke all on function public.crm_respuesta_usada(uuid) from public, anon;
grant execute on function public.crm_respuesta_usada(uuid) to authenticated;
