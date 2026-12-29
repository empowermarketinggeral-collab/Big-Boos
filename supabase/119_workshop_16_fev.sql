-- =========================================================
-- 119 - Workshop "Ninguém percebe o que vendes" passa para 16/2/2027
-- =========================================================
-- Corre depois da 118. Pode correr-se mais do que uma vez.
-- A hora individual (Agendamento da marca Bia Melo) passa a abrir a
-- 17/2/2027, o dia a seguir ao workshop. As datas dos emails estão na
-- função workshop-npov. O cron da 117 pode desligar-se depois de 24/2/2027:
--   select cron.unschedule('workshop-npov');
-- =========================================================

do '
declare
  v_brand constant uuid := ''dfd749c2-73ab-4e0d-a68e-8b63388fa72f'';
  v_staff uuid;
begin
  select id into v_staff from booking_staff
  where brand_id = v_brand and name = ''Bia Melo'' and status = ''active'' limit 1;
  if v_staff is null then
    raise exception ''Falta a profissional Bia Melo: corre primeiro a migração 118. Nada foi alterado.'';
  end if;

  -- Fechado até ao dia a seguir ao workshop.
  update booking_time_off
  set ends_at = ''2027-02-17T00:00:00Z'', reason = ''Antes do workshop de 16/2''
  where staff_id = v_staff and reason in (''Antes do workshop de 2/2'', ''Antes do workshop de 16/2'');
  if not found then
    insert into booking_time_off (brand_id, staff_id, starts_at, ends_at, reason)
    values (v_brand, v_staff, ''2026-12-01T00:00:00Z'', ''2027-02-17T00:00:00Z'', ''Antes do workshop de 16/2'');
  end if;

  -- A página de marcação só mostra dias a partir de 17/2.
  update brands
  set booking_style = coalesce(booking_style, ''{}''::jsonb) || ''{"bookingFrom":"2027-02-17"}''::jsonb
  where id = v_brand;
end;
';

select booking_style ->> 'bookingFrom' as hora_individual_a_partir_de
from brands where id = 'dfd749c2-73ab-4e0d-a68e-8b63388fa72f';
