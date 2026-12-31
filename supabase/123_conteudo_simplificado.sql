-- =========================================================
-- EMPOWER OS — CONTEÚDO NUM SÓ MÓDULO (plano de simplificação, parte 6)
-- =========================================================
-- Corre isto depois do 122_agendamento_visitas.sql.
--
-- Só acrescenta: nenhuma coluna, linha ou tabela existente é apagada.
-- Os conteúdos, roteiros, stories, planeamentos e aniversários que já
-- existem continuam onde estão e aparecem no módulo novo.
--
--  1. contents: roteiro (um só campo), estados "ideia" e "em produção",
--     plano do mês (mês + semana), datas de envio/decisão e Metricool.
--  2. content_month_plans: objetivo, meta e tema de cada semana.
--  3. content_settings: aprovação, tipos, redes e marca do Metricool.
--     A chave do Metricool fica no Vault (content_metricool_secrets, que
--     o browser nunca lê).
--  4. content_share_links: link fixo da cliente para aprovar, sem login.
--  5. content_comments: comentários (com marca numa imagem).
--  6. approve_content (mesmo comportamento de sempre) e
--     approve_content_script, com a parte comum só para a service role.
--  7. Aviso à equipa quando um conteúdo espera pela cliente há X dias.
-- =========================================================

-- ---------------------------------------------------------
-- 1. contents
-- ---------------------------------------------------------
alter table contents add column if not exists script text;
alter table contents add column if not exists script_status text;
alter table contents add column if not exists script_note text;
alter table contents add column if not exists inspiration_url text;
alter table contents add column if not exists plan_month date;
alter table contents add column if not exists plan_week smallint;
alter table contents add column if not exists sent_for_approval_at timestamptz;
alter table contents add column if not exists approval_reminded_at timestamptz;
alter table contents add column if not exists decided_at timestamptz;
alter table contents add column if not exists decided_by_name text;
alter table contents add column if not exists metricool_post_id text;
alter table contents add column if not exists metricool_uuid text;
alter table contents add column if not exists metricool_status text;
alter table contents add column if not exists metricool_error text;

comment on column contents.script is 'Roteiro do conteúdo (um só campo de texto).';
comment on column contents.script_status is 'Aprovação do roteiro: null (não precisa), pending, approved, rejected.';
comment on column contents.plan_month is 'Mês do Plano do mês a que a ideia pertence (dia 1).';
comment on column contents.plan_week is 'Semana do mês no plano (1 a 5).';
comment on column contents.metricool_status is 'scheduled, error ou removed.';

alter table contents drop constraint if exists contents_script_status_check;
alter table contents add constraint contents_script_status_check
  check (script_status is null or script_status in ('pending', 'approved', 'rejected'));

alter table contents drop constraint if exists contents_plan_week_check;
alter table contents add constraint contents_plan_week_check
  check (plan_week is null or plan_week between 1 and 5);

alter table contents drop constraint if exists contents_metricool_status_check;
alter table contents add constraint contents_metricool_status_check
  check (metricool_status is null or metricool_status in ('scheduled', 'error', 'removed'));

-- Estados novos: idea (ideia) e producing (em produção). Os antigos ficam.
alter table contents drop constraint if exists contents_approval_status_check;
alter table contents add constraint contents_approval_status_check
  check (approval_status in ('idea', 'producing', 'pending', 'approved', 'rejected', 'scheduled', 'published'));

create index if not exists idx_contents_brand_date on contents(brand_id, scheduled_date);
create index if not exists idx_contents_brand_plan on contents(brand_id, plan_month) where plan_month is not null;

-- ---------------------------------------------------------
-- 2. Plano do mês
-- ---------------------------------------------------------
create table if not exists content_month_plans (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  month date not null,
  objective text check (objective is null or char_length(objective) <= 500),
  goal text check (goal is null or char_length(goal) <= 500),
  weeks jsonb not null default '[]'::jsonb,  -- [{ n, theme }]
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (brand_id, month)
);

alter table content_month_plans enable row level security;
drop policy if exists content_month_plans_select on content_month_plans;
create policy content_month_plans_select on content_month_plans for select using (
  can_manage_brand(brand_id) or is_approver_of(brand_id)
);
drop policy if exists content_month_plans_write on content_month_plans;
create policy content_month_plans_write on content_month_plans for all using (can_manage_brand(brand_id))
  with check (can_manage_brand(brand_id));

-- ---------------------------------------------------------
-- 3. Definições do conteúdo por marca
-- ---------------------------------------------------------
create table if not exists content_settings (
  brand_id uuid primary key references brands(id) on delete cascade,
  approver_name text check (approver_name is null or char_length(approver_name) <= 120),
  approver_phone text check (approver_phone is null or char_length(approver_phone) <= 40),
  link_approval boolean not null default true,
  scripts_need_approval boolean not null default false,
  remind_after_days smallint not null default 2 check (remind_after_days between 0 and 14),
  auto_schedule boolean not null default true,
  default_time time not null default '18:00',
  content_types text[] not null default array['post', 'carrossel', 'reel', 'stories'],
  networks text[] not null default array['instagram', 'facebook'],
  metricool_user_id text,
  metricool_blog_id text,
  metricool_blog_name text,
  metricool_networks text[] not null default '{}',
  metricool_connected_at timestamptz,
  updated_at timestamptz default now()
);

alter table content_settings enable row level security;
drop policy if exists content_settings_select on content_settings;
create policy content_settings_select on content_settings for select using (can_manage_brand(brand_id));
drop policy if exists content_settings_write on content_settings;
create policy content_settings_write on content_settings for all using (can_manage_brand(brand_id))
  with check (can_manage_brand(brand_id));

-- A chave do Metricool: só a service role (função metricool) lê e escreve.
create table if not exists content_metricool_secrets (
  brand_id uuid primary key references brands(id) on delete cascade,
  token_ref uuid not null,
  updated_at timestamptz default now()
);
alter table content_metricool_secrets enable row level security;
revoke all on content_metricool_secrets from anon, authenticated;

-- ---------------------------------------------------------
-- 4. Link da cliente para aprovar (um por marca)
-- ---------------------------------------------------------
create table if not exists content_share_links (
  brand_id uuid primary key references brands(id) on delete cascade,
  token text not null unique check (char_length(token) >= 32),
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);

alter table content_share_links enable row level security;
drop policy if exists content_share_links_team on content_share_links;
create policy content_share_links_team on content_share_links for all using (can_manage_brand(brand_id))
  with check (can_manage_brand(brand_id));

-- ---------------------------------------------------------
-- 5. Comentários (equipa e cliente), com marca opcional numa imagem
-- ---------------------------------------------------------
create table if not exists content_comments (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  content_id uuid not null references contents(id) on delete cascade,
  author_kind text not null check (author_kind in ('team', 'client')),
  author_id uuid references profiles(id) on delete set null,
  author_name text check (author_name is null or char_length(author_name) <= 120),
  body text not null check (char_length(body) between 1 and 4000),
  pin jsonb,  -- { media: índice da imagem, x: 0..1, y: 0..1, n: número }
  created_at timestamptz default now()
);
create index if not exists idx_content_comments_content on content_comments(content_id, created_at);

alter table content_comments enable row level security;
drop policy if exists content_comments_select on content_comments;
create policy content_comments_select on content_comments for select using (
  can_manage_brand(brand_id) or is_approver_of(brand_id)
);
drop policy if exists content_comments_insert on content_comments;
create policy content_comments_insert on content_comments for insert with check (
  author_id = auth.uid()
  and exists (select 1 from contents x where x.id = content_id and x.brand_id = content_comments.brand_id)
  and (
    (author_kind = 'team' and can_manage_brand(brand_id))
    or (author_kind = 'client' and is_approver_of(brand_id))
  )
);
drop policy if exists content_comments_delete on content_comments;
create policy content_comments_delete on content_comments for delete using (can_manage_brand(brand_id));

-- ---------------------------------------------------------
-- 6. Aprovação: parte comum (só service role) + funções com permissão
-- ---------------------------------------------------------
-- Faz exatamente o que approve_content já fazia (estado, nota e posts no
-- Planeador para as redes ligadas diretamente) e regista quem e quando.
create or replace function content_apply_decision(p_id uuid, p_status text, p_note text, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_content record;
  v_platform text;
  v_account record;
  v_scheduled_at timestamptz;
begin
  if p_status not in ('approved', 'rejected') then
    raise exception 'status inválido: %', p_status;
  end if;

  update contents
     set approval_status = p_status,
         client_note = p_note,
         decided_at = now(),
         decided_by_name = left(p_name, 120)
   where id = p_id
  returning * into v_content;

  if not found then
    raise exception 'conteúdo não encontrado';
  end if;

  if p_status = 'approved' and v_content.scheduled_date is not null then
    v_scheduled_at := (v_content.scheduled_date + coalesce(v_content.scheduled_time, '12:00'::time)) at time zone 'Europe/Lisbon';

    for v_platform in select unnest(v_content.platform) loop
      select id into v_account from social_accounts
        where brand_id = v_content.brand_id and platform = v_platform and status = 'connected'
        limit 1;

      if found then
        insert into social_posts (brand_id, social_account_id, caption, media_urls, scheduled_at, status, approval_status, source_content_id)
        values (
          v_content.brand_id, v_account.id, v_content.caption, v_content.media_urls, v_scheduled_at,
          case when v_platform in ('instagram', 'facebook', 'threads', 'linkedin', 'youtube', 'tiktok') then 'scheduled' else 'manual_only' end,
          'approved', p_id
        )
        on conflict (source_content_id, social_account_id) where source_content_id is not null
        do update set
          caption = excluded.caption,
          media_urls = excluded.media_urls,
          scheduled_at = excluded.scheduled_at,
          status = excluded.status,
          approval_status = 'approved';
      end if;
    end loop;
  end if;
end;
$$;

create or replace function content_apply_script_decision(p_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('approved', 'rejected') then
    raise exception 'status inválido: %', p_status;
  end if;
  update contents set script_status = p_status, script_note = p_note where id = p_id;
  if not found then
    raise exception 'conteúdo não encontrado';
  end if;
end;
$$;

revoke all on function content_apply_decision(uuid, text, text, text) from public, anon, authenticated;
revoke all on function content_apply_script_decision(uuid, text, text) from public, anon, authenticated;
grant execute on function content_apply_decision(uuid, text, text, text) to service_role;
grant execute on function content_apply_script_decision(uuid, text, text) to service_role;

-- Avisa a equipa quando quem decide é a cliente (não a equipa).
create or replace function content_notify_team(p_brand uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_agency uuid;
begin
  v_agency := brand_agency(p_brand);
  if v_agency is null then return; end if;
  insert into notifications (agency_id, brand_id, area, message)
  values (v_agency, p_brand, 'conteudos', left(p_message, 500));
exception when others then
  null;
end;
$$;
revoke all on function content_notify_team(uuid, text) from public, anon, authenticated;
grant execute on function content_notify_team(uuid, text) to service_role;

create or replace function approve_content(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand_id uuid;
  v_title text;
  v_name text;
  v_is_team boolean;
begin
  if p_status not in ('approved', 'rejected') then
    raise exception 'status inválido: %', p_status;
  end if;

  select brand_id, coalesce(title, 'Conteúdo') into v_brand_id, v_title from contents where id = p_id;
  if v_brand_id is null then
    raise exception 'conteúdo não encontrado';
  end if;

  v_is_team := can_manage_brand(v_brand_id);
  if not (v_is_team or is_approver_of(v_brand_id)) then
    raise exception 'sem permissão para aprovar este conteúdo';
  end if;

  select coalesce(name, email) into v_name from profiles where id = auth.uid();
  perform content_apply_decision(p_id, p_status, p_note, v_name);

  if not v_is_team then
    perform content_notify_team(v_brand_id,
      case when p_status = 'approved' then 'A cliente aprovou: ' || v_title
           else 'A cliente pediu alterações: ' || v_title end);
  end if;
end;
$$;
grant execute on function approve_content(uuid, text, text) to authenticated;

create or replace function approve_content_script(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand_id uuid;
  v_title text;
  v_is_team boolean;
begin
  select brand_id, coalesce(title, 'Roteiro') into v_brand_id, v_title from contents where id = p_id;
  if v_brand_id is null then
    raise exception 'conteúdo não encontrado';
  end if;

  v_is_team := can_manage_brand(v_brand_id);
  if not (v_is_team or is_approver_of(v_brand_id)) then
    raise exception 'sem permissão para aprovar este roteiro';
  end if;

  perform content_apply_script_decision(p_id, p_status, p_note);

  if not v_is_team then
    perform content_notify_team(v_brand_id,
      case when p_status = 'approved' then 'A cliente aprovou o roteiro: ' || v_title
           else 'A cliente pediu alterações ao roteiro: ' || v_title end);
  end if;
end;
$$;
grant execute on function approve_content_script(uuid, text, text) to authenticated;

-- ---------------------------------------------------------
-- 7. Aviso à equipa: conteúdo à espera da cliente há X dias
-- ---------------------------------------------------------
create or replace function content_approval_reminders()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in
    select c.id, c.brand_id, coalesce(c.title, 'Conteúdo') as title,
           coalesce(s.remind_after_days, 2) as days
      from contents c
      left join content_settings s on s.brand_id = c.brand_id
     where (c.approval_status = 'pending' or c.script_status = 'pending')
       and c.sent_for_approval_at is not null
       and c.approval_reminded_at is null
       and coalesce(s.remind_after_days, 2) > 0
       and c.sent_for_approval_at < now() - make_interval(days => coalesce(s.remind_after_days, 2))
  loop
    perform content_notify_team(r.brand_id,
      r.title || ' está à espera da cliente há ' || r.days || ' dias. Pode lembrá-la em Conteúdo, Para aprovar.');
    update contents set approval_reminded_at = now() where id = r.id;
  end loop;
end;
$$;
revoke all on function content_approval_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'content-approval-reminders') then
    perform cron.unschedule('content-approval-reminders');
  end if;
  perform cron.schedule('content-approval-reminders', '17 * * * *', 'select content_approval_reminders()');
end $$;
