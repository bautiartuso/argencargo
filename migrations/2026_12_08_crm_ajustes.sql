-- 08/12/2026 — Ajustes del CRM que no van en el código (el repositorio es público).
-- Los valores se cargan directo en la base, no acá:
--   comision_escalones        → [{ "desde": <limpio del mes en USD>, "pct": <porcentaje> }, …]
--   comision_cuentas_propias  → ["<código de cliente>", …]  (cuentas del dueño: no cuentan para la comisión)
-- Solo los lee el servidor con la clave de servicio (lib/objetivos.js): RLS prendido y sin policies.
create table if not exists public.crm_ajustes (
  clave text primary key,
  valor jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.crm_ajustes enable row level security;
revoke all on public.crm_ajustes from anon, authenticated;
