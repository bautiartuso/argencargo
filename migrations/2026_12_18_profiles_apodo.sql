-- Como se presenta cada uno por WhatsApp (18/12/2026): lo usa Seguimiento para el primer mensaje
-- que un vendedor manda desde su numero a alguien que venia hablando con otro numero.
alter table public.profiles add column if not exists apodo text;
comment on column public.profiles.apodo is 'Como se presenta por WhatsApp (mensajes de Seguimiento). Si falta, el primer nombre.';
