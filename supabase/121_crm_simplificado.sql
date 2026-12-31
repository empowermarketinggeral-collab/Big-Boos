-- =========================================================
-- 121 — CRM simplificado (parte 3 do plano)
-- =========================================================
-- Só acrescenta: colunas novas, um gatilho e uma função de leitura.
-- Não apaga nem altera dados que já existem (os preenchimentos
-- abaixo só escrevem em colunas novas que estavam vazias).
--
-- 1. tags.category e tags.description: tags com significado
--    (estado da cliente, origem, interesse, postas sozinhas, do sistema).
-- 2. deals.stage_changed_at: há quantos dias o negócio está na fase,
--    para "Só os parados há mais de 7 dias".
-- 3. crm_contact_overview(marca): última interação e próxima marcação
--    de cada contacto, para a lista de contactos. Corre com as
--    permissões de quem pede (RLS normal), não é security definer.
-- =========================================================

-- 1. Tags com significado
alter table tags add column if not exists category text;
alter table tags add column if not exists description text;

alter table tags drop constraint if exists tags_category_check;
alter table tags add constraint tags_category_check
  check (category is null or category in ('estado', 'origem', 'interesse', 'auto', 'sistema'));

comment on column tags.category is
  'Grupo da tag no CRM: estado (da cliente), origem, interesse, auto (posta sozinha: Hotmart, Agendamento), sistema (regra do Big Boss). Null = sem grupo.';
comment on column tags.description is 'O que a tag quer dizer, escrito pela equipa.';

-- Só nas tags ainda sem grupo: as da Hotmart ficam "postas sozinhas"
-- e a de anular a subscrição fica "do sistema".
update tags set category = 'sistema'
  where category is null and lower(name) = 'rgpd:opt-out';
update tags set category = 'auto'
  where category is null
    and (lower(name) like 'comprou:%' or lower(name) like 'carrinho:%'
      or lower(name) like 'reembolso:%' or lower(name) like 'evento:%');

-- 2. Há quantos dias o negócio está na fase
alter table deals add column if not exists stage_changed_at timestamptz;

-- Preenche os que já existem: a última mudança de fase registada, ou a criação.
update deals d set stage_changed_at = coalesce(
  (select max(a.created_at) from activities a where a.deal_id = d.id and a.type = 'stage_change'),
  d.created_at)
where d.stage_changed_at is null;

alter table deals alter column stage_changed_at set default now();

create or replace function deals_touch_stage_changed_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.stage_changed_at := coalesce(new.stage_changed_at, now());
  elsif new.stage_id is distinct from old.stage_id or new.status is distinct from old.status then
    new.stage_changed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_deals_stage_changed_at on deals;
create trigger trg_deals_stage_changed_at
  before insert or update on deals
  for each row execute function deals_touch_stage_changed_at();

-- 3. Última interação e próxima marcação de cada contacto
create or replace function crm_contact_overview(p_brand uuid)
returns table (contact_id uuid, last_at timestamptz, last_kind text, next_booking_at timestamptz)
language sql stable set search_path = public as $$
  with
  wa as (
    select wc.contact_id, max(wc.last_inbound_at) as at
    from whatsapp_conversations wc
    where wc.brand_id = p_brand and wc.contact_id is not null and wc.last_inbound_at is not null
    group by wc.contact_id
  ),
  em as (
    select c.id as contact_id, c.last_engaged_at as at
    from contacts c
    where c.brand_id = p_brand and c.last_engaged_at is not null
  ),
  fs as (
    select f.contact_id, max(f.submitted_at) as at
    from form_submissions f
    where f.brand_id = p_brand and f.contact_id is not null
    group by f.contact_id
  ),
  bk as (
    select b.contact_id,
      max(b.starts_at) filter (where b.starts_at <= now()) as at,
      min(b.starts_at) filter (where b.starts_at > now() and b.status in ('confirmed', 'pending_payment')) as next_at
    from booking_appointments b
    where b.brand_id = p_brand and b.contact_id is not null and b.status <> 'cancelled'
    group by b.contact_id
  ),
  allx as (
    select wa.contact_id, wa.at, 'whatsapp'::text as kind from wa
    union all select em.contact_id, em.at, 'email' from em
    union all select fs.contact_id, fs.at, 'formulario' from fs
    union all select bk.contact_id, bk.at, 'marcacao' from bk where bk.at is not null
  ),
  last as (
    select distinct on (allx.contact_id) allx.contact_id, allx.at, allx.kind
    from allx
    order by allx.contact_id, allx.at desc
  )
  select c.id, last.at, last.kind, bk.next_at
  from contacts c
  left join last on last.contact_id = c.id
  left join bk on bk.contact_id = c.id
  where c.brand_id = p_brand
$$;

revoke all on function crm_contact_overview(uuid) from public, anon;
grant execute on function crm_contact_overview(uuid) to authenticated;
