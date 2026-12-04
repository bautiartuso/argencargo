-- Retiro propio de un contenedor marítimo (04/12/2026): la carga de ese contenedor se retira en otra
-- dirección (no la oficina) y el cliente elige una hora, no una franja. Si retiro_address está vacío,
-- todo sigue como siempre. Lo lee lib/retiro-lugar.js (retiroEspecialDe).
alter table public.maritime_containers
  add column if not exists retiro_address text,
  add column if not exists retiro_locality text,
  add column if not exists retiro_hours text,
  add column if not exists retiro_horas text[];
