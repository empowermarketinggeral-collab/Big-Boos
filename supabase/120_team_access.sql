-- =========================================================
-- 120 — Equipa e acessos: convidar pessoas dentro do Big Boss
-- =========================================================
-- Só acrescenta: uma coluna nova em profiles e funções novas.
-- Não apaga nem altera dados que já existem.
--
-- 1. profiles.team_brand_ids: marcas em que alguém da EQUIPA
--    (membro / agencia_membro) pode trabalhar. Vazio (null) = todas
--    as marcas da agência, que é o que todos têm hoje. Quem já existe
--    fica com null, por isso ninguém perde acesso.
-- 2. can_manage_brand passa a respeitar essa lista.
-- 3. A lista de marcas (brands) também.
-- 4. Ninguém pode mudar a própria lista (como já acontece com role,
--    agency_id e brand_ids).
-- 5. team_list(): a lista da página Equipa e acessos, com quem ainda
--    não entrou (convite pendente).
-- 6. team_usage(): utilizadores usados e limite do plano.
-- 7. team_auth_user_id(): só para a função team-invite (service role).
-- =========================================================

-- 1.
alter table profiles add column if not exists team_brand_ids uuid[];

comment on column profiles.team_brand_ids is
  'Equipa (membro/agencia_membro): marcas em que pode trabalhar. Null ou vazio = todas as marcas da agência.';

create or replace function my_team_brand_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select team_brand_ids from profiles where id = auth.uid()
$$;

create or replace function my_team_unrestricted() returns boolean
language sql stable security definer set search_path = public as $$
  select my_role() not in ('membro', 'agencia_membro')
      or coalesce(cardinality(my_team_brand_ids()), 0) = 0
$$;

-- 2.
create or replace function can_manage_brand(target_brand uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select can_manage_agency(brand_agency(target_brand))
     and (my_team_unrestricted() or target_brand = any(my_team_brand_ids()))
$$;

-- 3.
drop policy if exists brands_select on brands;
create policy brands_select on brands for select using (
  can_manage_brand(id) or id = any(my_brand_ids())
);

drop policy if exists brands_insert on brands;
create policy brands_insert on brands for insert with check (
  can_manage_agency(agency_id) and my_team_unrestricted()
);

drop policy if exists brands_update on brands;
create policy brands_update on brands for update using (can_manage_brand(id));

-- 4.
create or replace function prevent_self_privilege_escalation() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() = old.id then
    if new.role is distinct from old.role
       or new.agency_id is distinct from old.agency_id
       or new.brand_ids is distinct from old.brand_ids
       or new.team_brand_ids is distinct from old.team_brand_ids then
      raise exception 'Não podes alterar o teu próprio papel, agência ou marcas associadas.';
    end if;
  end if;
  return new;
end;
$$;

-- 5.
create or replace function team_list(p_agency uuid default null)
returns table (
  id uuid, name text, email text, role text, agency_id uuid, agency_name text,
  brand_ids uuid[], team_brand_ids uuid[], last_sign_in_at timestamptz,
  invited_at timestamptz, created_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := my_role();
  v_agency uuid;
  v_brands uuid[];
begin
  if v_role = 'admin_geral' then
    v_agency := p_agency;
  elsif v_role = 'agencia_admin' then
    v_agency := my_agency();
  else
    return;
  end if;

  if v_agency is not null then
    select coalesce(array_agg(b.id), '{}') into v_brands from brands b where b.agency_id = v_agency;
  end if;

  return query
    select p.id, p.name, p.email, p.role, p.agency_id, a.name,
           p.brand_ids, p.team_brand_ids, u.last_sign_in_at, u.invited_at, p.created_at
    from profiles p
    left join agencies a on a.id = p.agency_id
    left join auth.users u on u.id = p.id
    where v_agency is null
       or p.agency_id = v_agency
       or (p.role in ('aprovador_marca', 'agencia_aprovador') and p.brand_ids && v_brands)
    order by p.name nulls last, p.email;
end;
$$;

revoke all on function team_list(uuid) from public, anon;
grant execute on function team_list(uuid) to authenticated;

-- 6.
create or replace function team_usage(p_agency uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := my_role();
  v_agency uuid;
  v_root boolean;
  v_limit int;
  v_plan text;
  v_used int;
  v_clients int;
begin
  if v_role = 'admin_geral' then
    v_agency := coalesce(p_agency, my_agency());
  elsif v_role = 'agencia_admin' then
    v_agency := my_agency();
  else
    return null;
  end if;
  if v_agency is null then
    return null;
  end if;

  select coalesce(is_root, false) into v_root from agencies where id = v_agency;

  select (pl.limits->>'users')::int, pl.name into v_limit, v_plan
  from subscriptions s join plans pl on pl.id = s.plan_id
  where s.agency_id = v_agency and s.status in ('active', 'trialing')
  limit 1;

  select count(*) into v_used from profiles
  where agency_id = v_agency and role in ('agencia_admin', 'agencia_membro', 'membro');

  select count(*) into v_clients from profiles
  where role in ('aprovador_marca', 'agencia_aprovador')
    and brand_ids && coalesce((select array_agg(b.id) from brands b where b.agency_id = v_agency), '{}');

  return jsonb_build_object(
    'used', v_used,
    'limit', case when v_root or v_limit is null or v_limit < 0 then null else v_limit end,
    'plan', v_plan,
    'clients', v_clients
  );
end;
$$;

revoke all on function team_usage(uuid) from public, anon;
grant execute on function team_usage(uuid) to authenticated;

-- 7.
create or replace function team_auth_user_id(p_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) limit 1
$$;

revoke all on function team_auth_user_id(text) from public, anon, authenticated;
grant execute on function team_auth_user_id(text) to service_role;
