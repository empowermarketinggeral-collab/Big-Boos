-- =========================================================
-- 124 — Marca e Estratégia + Contrato e faturação (plano de simplificação, parte 7)
--
-- Só acrescenta. Nada do que já existe é apagado nem alterado:
--   * brands.contract_scope e brands.brand_book ficam como estão
--     (o ecrã novo lê-os e mostra-os enquanto não houver dados novos);
--   * a tabela antiga "reports" fica intacta e continua a abrir.
--
-- Novo:
--   1. brand_agreements: o que foi acordado com a marca (serviço, o que
--      inclui, o que não inclui, valor, datas). Cliente só lê.
--   2. brand_monthly_reports: o relatório do mês (leitura da equipa,
--      próximos passos, números das redes, fotografia dos números do
--      Big Boss no momento do envio). A cliente só vê os enviados.
--   3. brand_month_stats(marca, mês): números do Big Boss para o mês e o
--      anterior (marcações, faltas, valor, contactos novos). Corre com as
--      permissões de quem chama (sem security definer).
--   4. brand_report_send(relatorio): guarda os números, marca como
--      enviado e avisa a cliente no sino.
-- Pode correr-se mais de uma vez.
-- =========================================================

-- 1. O QUE FOI ACORDADO ---------------------------------------------------
create table if not exists brand_agreements (
  brand_id uuid primary key references brands(id) on delete cascade,
  service text,
  includes text[] not null default '{}',
  excludes text,
  price_cents integer check (price_cents is null or price_cents >= 0),
  period text not null default 'mes' check (period in ('mes', 'ano', 'unico')),
  start_date date,
  renew_date date,
  notes text,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table brand_agreements enable row level security;

drop policy if exists brand_agreements_select on brand_agreements;
create policy brand_agreements_select on brand_agreements for select
  using (can_manage_brand(brand_id) or is_brand_member(brand_id));

drop policy if exists brand_agreements_write on brand_agreements;
create policy brand_agreements_write on brand_agreements for all
  using (can_manage_brand(brand_id)) with check (can_manage_brand(brand_id));

-- 2. RELATÓRIO DO MÊS -----------------------------------------------------
create table if not exists brand_monthly_reports (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  goal_value numeric,
  social jsonb not null default '{}'::jsonb,
  business jsonb,
  reading text,
  next_steps jsonb not null default '[]'::jsonb,
  sent_at timestamptz,
  sent_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brand_id, month)
);

create index if not exists idx_brand_monthly_reports_brand on brand_monthly_reports(brand_id, month desc);

alter table brand_monthly_reports enable row level security;

drop policy if exists brand_monthly_reports_select on brand_monthly_reports;
create policy brand_monthly_reports_select on brand_monthly_reports for select
  using (can_manage_brand(brand_id) or (sent_at is not null and is_approver_of(brand_id)));

drop policy if exists brand_monthly_reports_write on brand_monthly_reports;
create policy brand_monthly_reports_write on brand_monthly_reports for all
  using (can_manage_brand(brand_id)) with check (can_manage_brand(brand_id));

-- 3. NÚMEROS DO BIG BOSS PARA O MÊS ----------------------------------------
-- Uma visita conta uma vez (só a primeira parte, visit_lead). Valor = soma
-- dos preços das marcações concluídas. Datas no mês de Lisboa.
create or replace function brand_month_stats(p_brand uuid, p_month date)
returns jsonb
language sql stable
set search_path = public
as $fn$
  with bounds as (
    select
      (date_trunc('month', p_month)::date)::timestamp at time zone 'Europe/Lisbon' as cur_from,
      ((date_trunc('month', p_month) + interval '1 month')::date)::timestamp at time zone 'Europe/Lisbon' as cur_to,
      ((date_trunc('month', p_month) - interval '1 month')::date)::timestamp at time zone 'Europe/Lisbon' as prev_from
  ),
  appts as (
    select a.starts_at, a.status, coalesce(a.total_price, sv.price, 0) as price,
           coalesce(a.visit_lead, true) as lead
    from booking_appointments a
    cross join bounds b
    left join booking_services sv on sv.id = a.service_id
    where a.brand_id = p_brand and a.starts_at >= b.prev_from and a.starts_at < b.cur_to
  ),
  per as (
    select
      case when starts_at >= (select cur_from from bounds) then 'cur' else 'prev' end as k,
      count(*) filter (where lead and status in ('confirmed', 'completed')) as visits,
      count(*) filter (where lead and status = 'no_show') as no_shows,
      coalesce(sum(price) filter (where status = 'completed'), 0) as revenue
    from appts
    group by 1
  ),
  leads as (
    select
      case when c.created_at >= (select cur_from from bounds) then 'cur' else 'prev' end as k,
      count(*) as n
    from contacts c, bounds b
    where c.brand_id = p_brand and c.created_at >= b.prev_from and c.created_at < b.cur_to
    group by 1
  )
  select jsonb_build_object(
    'visits', coalesce((select visits from per where k = 'cur'), 0),
    'visitsPrev', coalesce((select visits from per where k = 'prev'), 0),
    'noShows', coalesce((select no_shows from per where k = 'cur'), 0),
    'noShowsPrev', coalesce((select no_shows from per where k = 'prev'), 0),
    'revenue', coalesce((select revenue from per where k = 'cur'), 0),
    'revenuePrev', coalesce((select revenue from per where k = 'prev'), 0),
    'leads', coalesce((select n from leads where k = 'cur'), 0),
    'leadsPrev', coalesce((select n from leads where k = 'prev'), 0)
  );
$fn$;

grant execute on function brand_month_stats(uuid, date) to authenticated;

-- 4. ENVIAR À CLIENTE ------------------------------------------------------
create or replace function brand_report_send(p_id uuid)
returns brand_monthly_reports
language plpgsql security definer
set search_path = public
as $fn$
declare
  v_report brand_monthly_reports;
  v_brand_name text;
  v_months text[] := array['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
begin
  select * into v_report from brand_monthly_reports where id = p_id;
  if not found then
    raise exception 'Relatório não encontrado.';
  end if;
  if not can_manage_brand(v_report.brand_id) then
    raise exception 'Sem permissão para enviar este relatório.';
  end if;

  update brand_monthly_reports
     set business = brand_month_stats(v_report.brand_id, v_report.month),
         sent_at = now(),
         sent_by = auth.uid(),
         updated_at = now()
   where id = p_id
   returning * into v_report;

  select name into v_brand_name from brands where id = v_report.brand_id;
  insert into notifications (agency_id, brand_id, area, actor_user_id, message)
  values (
    brand_agency(v_report.brand_id), v_report.brand_id, 'plano_estrategico', auth.uid(),
    'O relatório de ' || v_months[extract(month from v_report.month)::int] || ' de ' || coalesce(v_brand_name, 'a marca') || ' está pronto. Veja em Marca e Estratégia, Resultados.'
  );

  return v_report;
end;
$fn$;

revoke all on function brand_report_send(uuid) from public, anon;
grant execute on function brand_report_send(uuid) to authenticated;
