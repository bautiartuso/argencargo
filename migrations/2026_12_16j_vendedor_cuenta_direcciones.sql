-- 16/12/2026 · Cuenta del vendedor y direcciones de depósito.
--
-- vendedor_pagos: cada pago que se le hace a un vendedor (el de fin de mes, un adelanto o una parte),
-- con día y medio. La cuenta del vendedor es: comisiones liquidadas − pagos. Una liquidación queda
-- «pagada» cuando los pagos acumulados la cubren (lo concilia /api/admin/vendedores).
-- crm_direcciones: las direcciones de depósito que el vendedor le pasa al cliente. Las carga el dueño
-- (Admin → Comercial → Vendedores → Direcciones); el vendedor las ve y las copia desde el CRM.
-- Las dos se leen y escriben solo por las rutas del servidor (clave de servicio): RLS sin policies.

create table if not exists vendedor_pagos (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references profiles(id) on delete cascade,
  fecha date not null,
  monto_usd numeric(12,2) not null check (monto_usd > 0),
  medio text not null check (medio in ('transferencia', 'efectivo')),
  nota text,
  finance_entry_id uuid,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists vendedor_pagos_vendedor on vendedor_pagos (vendedor_id, fecha);
alter table vendedor_pagos enable row level security;

create table if not exists crm_direcciones (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  texto text not null default '',
  orden int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table crm_direcciones enable row level security;
