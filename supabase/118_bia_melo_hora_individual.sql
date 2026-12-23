-- =========================================================
-- 118 - Agendamento da hora individual (marca Bia Melo)
-- =========================================================
-- Corre depois da 117. Pode correr-se mais do que uma vez.
-- Terças e quartas, 14h00 às 18h00 (hora de Lisboa), blocos de 1 hora,
-- a partir de 3/2/2027. Página privada: só abre com o link, que tem um código
-- ao calhas criado aqui (não fica no repositório). O link sai no fim.
-- Os emails das marcações usam a ligação de email da marca Empower.
-- =========================================================

do '
declare
  v_brand constant uuid := ''dfd749c2-73ab-4e0d-a68e-8b63388fa72f'';
  v_empower constant uuid := ''a3079b0a-9f31-445e-8226-5a90a561a856'';
  v_staff uuid;
  v_service uuid;
begin
  if not exists (select 1 from brands where id = v_brand) then raise exception ''Marca Bia Melo não encontrada.''; end if;
  if exists (select 1 from booking_services where brand_id = v_brand and status = ''active'' and name <> ''1 hora com a Bia'') then
    raise exception ''A marca Bia Melo já tem outros serviços no Agendamento. Nada foi alterado.'';
  end if;

  select id into v_staff from booking_staff where brand_id = v_brand and name = ''Bia Melo'' and status = ''active'' limit 1;
  if v_staff is null then
    insert into booking_staff (brand_id, name) values (v_brand, ''Bia Melo'') returning id into v_staff;
  end if;

  select id into v_service from booking_services where brand_id = v_brand and name = ''1 hora com a Bia'' and status = ''active'' limit 1;
  if v_service is null then
    insert into booking_services (brand_id, name, description, duration_minutes)
    values (v_brand, ''1 hora com a Bia'', ''Online, no Google Meet. Revemos as três decisões e o primeiro passo a seguir. Usa o email com que compraste o bilhete.'', 60)
    returning id into v_service;
  end if;
  insert into booking_service_staff (service_id, staff_id, brand_id) values (v_service, v_staff, v_brand) on conflict do nothing;

  -- 2 = terça, 3 = quarta
  delete from booking_availability where staff_id = v_staff;
  insert into booking_availability (brand_id, staff_id, weekday, start_time, end_time)
  values (v_brand, v_staff, 2, ''14:00'', ''18:00''), (v_brand, v_staff, 3, ''14:00'', ''18:00'');

  -- Fechado até ao dia a seguir ao workshop.
  if not exists (select 1 from booking_time_off where staff_id = v_staff and reason = ''Antes do workshop de 2/2'') then
    insert into booking_time_off (brand_id, staff_id, starts_at, ends_at, reason)
    values (v_brand, v_staff, ''2026-12-01T00:00:00Z'', ''2027-02-03T00:00:00Z'', ''Antes do workshop de 2/2'');
  end if;

  -- bookingFrom e bookingWeekdays: a página só mostra estes dias.
  update brands set
    booking_slug = case when booking_slug like ''hora-bia-%'' then booking_slug
      else ''hora-bia-'' || substr(replace(gen_random_uuid()::text, ''-'', ''''), 1, 12) end,
    booking_style = ''{"accentColor":"#2C0F4E","accentInk":"#F3E9FF","background":"#F7F1FF","surface":"#FFFFFF","ink":"#1C0B33"}''::jsonb
      || coalesce(booking_style, ''{}''::jsonb)
      || ''{"bookingFrom":"2027-02-03","bookingWeekdays":[2,3],"bookingSubtitle":"Escolhe o dia e a hora que te dão mais jeito."}''::jsonb
  where id = v_brand;

  if not exists (select 1 from email_domains where brand_id = v_brand) then
    insert into email_domains (brand_id, domain, from_name, from_email, verified, provider_ref, api_key_ref, reply_to)
    select v_brand, domain, ''Bia Melo'', from_email, verified, provider_ref, api_key_ref, reply_to
    from email_domains where brand_id = v_empower limit 1;
    if not found then raise exception ''A marca Empower não tem email ligado. Nada foi alterado.''; end if;
  end if;

  insert into booking_reminder_settings (brand_id, type, enabled, channel, message_template) values
    (v_brand, ''confirmation'', true, ''email'',
     ''<p>Olá, {{primeiro_nome}}.</p><p>A tua hora comigo está marcada para <strong>{{data}}, às {{hora}}</strong> (hora de Lisboa).</p><p>É online e dura 1 hora. O link do Google Meet chega antes da hora.</p><p>Bia Melo</p>''),
    (v_brand, ''reminder_24h'', true, ''email'',
     ''<p>Olá, {{primeiro_nome}}.</p><p>A nossa hora é amanhã, <strong>{{data}}, às {{hora}}</strong> (hora de Lisboa).</p><p>Tem à mão a tua página das três decisões.</p><p>Bia Melo</p>'')
  on conflict (brand_id, type) do nothing;
end;
';

-- Aviso no sino quando alguém marca (só nesta marca).
create or replace function bia_melo_booking_notify() returns trigger
language plpgsql security definer set search_path = public as '
begin
  insert into notifications (agency_id, brand_id, area, message)
  select b.agency_id, b.id, ''agendamento'',
    new.customer_name || '' marcou a hora individual: '' || to_char(new.starts_at at time zone ''Europe/Lisbon'', ''DD/MM "às" HH24:MI'')
    || ''. Contacto: '' || coalesce(new.customer_email, new.customer_phone, ''sem contacto'') || ''.''
  from brands b where b.id = new.brand_id;
  return new;
end;
';
revoke all on function bia_melo_booking_notify() from public, anon, authenticated;
drop trigger if exists bia_melo_booking_notify on booking_appointments;
create trigger bia_melo_booking_notify after insert on booking_appointments
  for each row when (new.brand_id = 'dfd749c2-73ab-4e0d-a68e-8b63388fa72f' and new.status = 'confirmed')
  execute function bia_melo_booking_notify();

-- Este é o link para o segredo BOOKING_URL.
select 'https://big-boos.vercel.app/agendar/' || booking_slug as booking_url
from brands where id = 'dfd749c2-73ab-4e0d-a68e-8b63388fa72f';
