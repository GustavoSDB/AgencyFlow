-- =====================================================================
-- AgencyFlow — Fundação: organizações, perfis, vínculos, permissões e auditoria
-- Valores monetários: SEMPRE em centavos inteiros (bigint).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Organizações (cada agência/ambiente é uma organização isolada por RLS)
-- is_demo = true identifica o ambiente de demonstração, separado dos dados reais
-- ---------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  app_name text not null default 'AgencyFlow',
  logo_url text,
  primary_color text not null default '#059669',
  document text,
  is_demo boolean not null default false,
  timezone text not null default 'America/Sao_Paulo',
  payment_instructions text,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  email text,
  avatar_url text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Vínculos usuário x organização com papel + permissões individuais
-- ---------------------------------------------------------------------
create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'finance', 'manager', 'collaborator')),
  permissions jsonb not null default '{}'::jsonb, -- sobrescritas: {"finance.view": true, "billing.approve": false}
  person_id uuid, -- FK adicionada após a criação de people
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- Permissões padrão por papel (espelhadas em src/lib/auth/permissions.ts)
create or replace function public.role_default_permissions(_role text)
returns text[]
language sql
immutable
as $$
  select case _role
    when 'owner' then array[
      'dashboard.view','finance.view','finance.edit','clients.view','clients.edit','contracts.view','contracts.edit',
      'people.view','people.edit','people.compensation','equipment.view','equipment.edit','subscriptions.view',
      'subscriptions.edit','billing.view','billing.manage','billing.approve','reports.view','ai.use',
      'settings.manage','users.manage','audit.view']
    when 'admin' then array[
      'dashboard.view','finance.view','finance.edit','clients.view','clients.edit','contracts.view','contracts.edit',
      'people.view','people.edit','people.compensation','equipment.view','equipment.edit','subscriptions.view',
      'subscriptions.edit','billing.view','billing.manage','billing.approve','reports.view','ai.use',
      'settings.manage','audit.view']
    when 'finance' then array[
      'dashboard.view','finance.view','finance.edit','clients.view','contracts.view','people.view','people.compensation',
      'subscriptions.view','subscriptions.edit','billing.view','billing.manage','billing.approve','reports.view','ai.use']
    when 'manager' then array[
      'clients.view','clients.edit','contracts.view','people.view','people.edit','equipment.view','equipment.edit',
      'subscriptions.view']
    else array[]::text[]
  end;
$$;

create or replace function public.is_member(_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = _org and m.user_id = auth.uid() and m.active
  );
$$;

create or replace function public.has_perm(_org uuid, _perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = _org
      and m.user_id = auth.uid()
      and m.active
      and (
        m.role = 'owner'
        or coalesce((m.permissions ->> _perm)::boolean, _perm = any (public.role_default_permissions(m.role)))
      )
  );
$$;

-- ---------------------------------------------------------------------
-- Utilitários de gatilho
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Auditoria: registra INSERT/UPDATE/DELETE das tabelas relevantes
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  user_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (org_id, created_at desc);

create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _row jsonb;
  _org uuid;
begin
  _row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  _org := case when tg_table_name = 'organizations' then (_row ->> 'id')::uuid else (_row ->> 'org_id')::uuid end;
  -- exclusão em cascata de uma organização inteira (ex.: ambiente de demonstração): sem trilha por linha
  if tg_op = 'DELETE' and not exists (select 1 from public.organizations where id = _org) then
    return old;
  end if;
  insert into public.audit_logs (org_id, user_id, action, entity, entity_id, before, after)
  values (
    _org,
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    _row ->> 'id',
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger audit_organizations after update or delete on public.organizations
  for each row execute function public.audit_trigger();
create trigger audit_memberships after insert or update or delete on public.memberships
  for each row execute function public.audit_trigger();

-- Impede que a organização fique sem proprietário ativo
create or replace function public.ensure_owner_remains()
returns trigger
language plpgsql
as $$
declare
  _org uuid := coalesce(old.org_id, new.org_id);
begin
  -- exclusão da organização inteira (cascata): permitido
  if not exists (select 1 from public.organizations where id = _org) then
    return coalesce(new, old);
  end if;
  if (tg_op = 'DELETE' and old.role = 'owner')
     or (tg_op = 'UPDATE' and old.role = 'owner' and (new.role <> 'owner' or not new.active)) then
    if not exists (
      select 1 from public.memberships
      where org_id = _org and role = 'owner' and active and id <> old.id
    ) then
      raise exception 'A organização precisa manter ao menos um proprietário ativo.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_keep_owner before update or delete on public.memberships
  for each row execute function public.ensure_owner_remains();
