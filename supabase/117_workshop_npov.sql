-- =========================================================
-- 117 - Workshop "Ninguém percebe o que vendes" (Bia Melo, 2/2/2027)
-- =========================================================
-- Corre depois da 116. Pode correr-se mais do que uma vez.
-- Precisa da função workshop-npov publicada (Verify JWT desligado).
--
-- workshop_registrations  uma linha por bilhete pago (sessão do Stripe)
-- workshop_email_sends    um registo por email e por inscrição (nunca repete)
-- workshop_alerts         avisos já dados à equipa (nunca repete)
-- Só a função escreve (service role). A equipa e a marca só leem.
-- =========================================================

create table if not exists workshop_registrations (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  stripe_session_id text not null unique,
  stripe_payment_intent text,
  ticket text not null check (ticket in ('97', '147')),
  amount_eur numeric not null,
  name text not null,
  email text not null,
  phone text,
  newsletter boolean not null default false,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  paid_at timestamptz not null,
  contact_id uuid references contacts(id) on delete set null,
  deal_id uuid references deals(id) on delete set null,
  notified_at timestamptz,
  booked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_workshop_registrations_pi on workshop_registrations(stripe_payment_intent);

create table if not exists workshop_email_sends (
  registration_id uuid not null references workshop_registrations(id) on delete cascade,
  email_key text not null,
  status text not null check (status in ('sending', 'sent', 'failed')),
  attempts int not null default 1,
  provider_ref text,
  error text,
  updated_at timestamptz not null default now(),
  primary key (registration_id, email_key)
);

create table if not exists workshop_alerts (
  key text primary key,
  brand_id uuid not null references brands(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table workshop_registrations enable row level security;
alter table workshop_email_sends enable row level security;
alter table workshop_alerts enable row level security;

drop policy if exists workshop_registrations_read on workshop_registrations;
create policy workshop_registrations_read on workshop_registrations for select using (is_brand_member(brand_id));
drop policy if exists workshop_email_sends_read on workshop_email_sends;
create policy workshop_email_sends_read on workshop_email_sends for select using (
  exists (select 1 from workshop_registrations r where r.id = registration_id and is_brand_member(r.brand_id))
);
drop policy if exists workshop_alerts_read on workshop_alerts;
create policy workshop_alerts_read on workshop_alerts for select using (is_brand_member(brand_id));

-- Cron de 5 em 5 minutos (mesmos segredos do Vault das automações).
-- Depois de 10/2/2027 pode desligar-se: select cron.unschedule('workshop-npov');
select cron.unschedule(jobid) from cron.job where jobname = 'workshop-npov';
select cron.schedule(
  'workshop-npov',
  '*/5 * * * *',
  '
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = ''automations_project_url'') || ''/functions/v1/workshop-npov'',
    headers := jsonb_build_object(
      ''Content-Type'', ''application/json'',
      ''Authorization'', ''Bearer '' || (select decrypted_secret from vault.decrypted_secrets where name = ''automations_service_role_key'')
    ),
    body := ''{}''::jsonb
  ) as request_id;
  '
);
