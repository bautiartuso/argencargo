-- Ajustes por depósito en el panel de Marítimos (02/12/2026).
-- ajustes.etapas: solapas que muestra el depósito (esperando, camino, deposito, contenedores, historial);
--   sin la clave = todas. Si no incluye esperando ni camino, el pedido nuevo entra directo a En depósito.
-- ajustes.sin_fotos: no se piden fotos del bulto ni de la mercadería.
-- ajustes.mercaderia_opcional: el pedido se puede guardar sin cargar qué mercadería es.
-- ajustes.tracking_obligatorio: hay que cargar el seguimiento o marcar "Sin seguimiento".
-- Los valores de cada depósito se cargan en la base (no van al repo).
alter table public.maritime_warehouses add column if not exists ajustes jsonb not null default '{}'::jsonb;
comment on column public.maritime_warehouses.ajustes is 'Ajustes del depósito en el panel de Marítimos: etapas (lista de solapas visibles; sin la clave = todas), sin_fotos, mercaderia_opcional, tracking_obligatorio';
