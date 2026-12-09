-- Pago de una gestión por compensación (09/12/2026): parte de lo que debía el cliente se cancela contra
-- algo que se le debe a él (mercadería extraviada por el courier). No es plata que entra: se anota para
-- que la gestión quede paga y se distinga del efectivo.
alter table payment_management_cobros drop constraint if exists payment_management_cobros_method_check;
alter table payment_management_cobros add constraint payment_management_cobros_method_check
  check (method = any (array['efectivo'::text, 'transferencia'::text, 'cripto'::text, 'compensacion'::text]));
