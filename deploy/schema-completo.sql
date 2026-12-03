-- AgencyFlow — esquema completo do banco (todas as migrações em ordem).
-- Cole no Supabase: SQL Editor > New query > Run. Rode UMA vez, em um projeto novo e vazio.


-- ================= 20261203000001_core.sql =================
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


-- ================= 20261203000002_finance.sql =================
-- =====================================================================
-- AgencyFlow — Núcleo financeiro
-- Modelo:
--   transactions  = títulos (contas a receber / a pagar), regime de COMPETÊNCIA
--   settlements   = baixas (recebimentos/pagamentos efetivos, parciais ou totais), regime de CAIXA
--   transfers     = transferências entre contas (não são receita nem despesa)
-- Nada financeiro é excluído: cancelamentos e estornos preservam o histórico.
-- =====================================================================

create table public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  type text not null check (type in ('bank', 'wallet', 'cash', 'reserve', 'investment', 'credit_card')),
  institution text,
  opening_balance_cents bigint not null default 0,
  opening_date date not null default (now() at time zone 'America/Sao_Paulo')::date,
  include_in_balance boolean not null default true,
  active boolean not null default true,
  color text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index financial_accounts_org_idx on public.financial_accounts (org_id);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),
  name text not null,
  -- grupo da DRE gerencial
  dre_group text not null check (dre_group in (
    'revenue', 'other_revenue', 'deduction', 'direct_cost', 'operating', 'administrative', 'financial',
    'investment' -- compra de bens: entra no caixa, fica fora da DRE (a DRE usa a depreciação)
  )),
  is_fixed boolean not null default false,
  is_personnel boolean not null default false,
  is_tools boolean not null default false,
  -- verbas de terceiros (ex.: mídia paga administrada em nome do cliente): fora de receitas/despesas próprias
  is_pass_through boolean not null default false,
  system_key text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, kind, name)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  description text not null check (length(trim(description)) > 0),
  category_id uuid references public.categories (id),
  client_id uuid,
  contract_id uuid,
  person_id uuid,
  subscription_id uuid,
  equipment_id uuid,
  recurring_rule_id uuid,
  supplier text,
  amount_cents bigint not null check (amount_cents > 0),
  competence_date date not null,
  due_date date not null,
  status text not null default 'pending'
    check (status in ('planned', 'pending', 'partial', 'paid', 'canceled', 'renegotiated')),
  payment_method text,
  account_id uuid references public.financial_accounts (id),
  responsible_person_id uuid,
  is_pass_through boolean not null default false,
  source text not null default 'manual'
    check (source in ('manual', 'contract', 'recurring_rule', 'subscription', 'payroll', 'equipment', 'renegotiation', 'import', 'demo')),
  -- chave de idempotência: impede lançamentos automáticos duplicados (ex.: contract:<id>:2026-12)
  recurrence_key text,
  renegotiated_from uuid references public.transactions (id),
  notes text,
  canceled_at timestamptz,
  cancel_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, recurrence_key)
);
create index transactions_org_due_idx on public.transactions (org_id, due_date);
create index transactions_org_comp_idx on public.transactions (org_id, competence_date);
create index transactions_client_idx on public.transactions (client_id);
create index transactions_contract_idx on public.transactions (contract_id);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  transaction_id uuid not null references public.transactions (id),
  account_id uuid not null references public.financial_accounts (id),
  amount_cents bigint not null check (amount_cents > 0),
  paid_at date not null,
  method text,
  notes text,
  reconciled boolean not null default false,
  reconciled_at timestamptz,
  reversed_at timestamptz,
  reversal_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index settlements_tx_idx on public.settlements (transaction_id);
create index settlements_org_paid_idx on public.settlements (org_id, paid_at);

create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  from_account_id uuid not null references public.financial_accounts (id),
  to_account_id uuid not null references public.financial_accounts (id),
  amount_cents bigint not null check (amount_cents > 0),
  date date not null,
  description text,
  reconciled boolean not null default false,
  reconciled_at timestamptz,
  reversed_at timestamptz,
  reversal_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (from_account_id <> to_account_id)
);
create index transfers_org_idx on public.transfers (org_id, date);

-- Regras de lançamentos recorrentes genéricos (aluguel, internet, contabilidade...)
create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  description text not null,
  category_id uuid references public.categories (id),
  supplier text,
  client_id uuid,
  person_id uuid,
  amount_cents bigint not null check (amount_cents > 0),
  frequency text not null check (frequency in ('monthly', 'yearly')),
  day_of_month int not null default 5 check (day_of_month between 1 and 31),
  month_of_year int check (month_of_year between 1 and 12),
  start_date date not null,
  end_date date,
  account_id uuid references public.financial_accounts (id),
  payment_method text,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  monthly_limit_cents bigint not null check (monthly_limit_cents >= 0),
  unique (org_id, category_id)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  type text not null check (type in (
    'revenue_monthly', 'profit_monthly', 'emergency_reserve', 'working_capital',
    'equipment_investment', 'growth_clients', 'growth_mrr', 'expense_reduction'
  )),
  name text not null,
  target_cents bigint not null check (target_cents >= 0),
  start_date date,
  end_date date,
  account_id uuid references public.financial_accounts (id),
  notes text,
  created_at timestamptz not null default now()
);

create table public.allocation_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  percent numeric(5, 2) not null check (percent >= 0 and percent <= 100),
  account_id uuid references public.financial_accounts (id),
  position int not null default 0
);

-- ---------------------------------------------------------------------
-- Integridade de baixas
-- ---------------------------------------------------------------------
create or replace function public.refresh_transaction_status(_tx uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _amount bigint;
  _status text;
  _paid bigint;
begin
  select amount_cents, status into _amount, _status from public.transactions where id = _tx for update;
  if _status in ('canceled', 'renegotiated') then
    return;
  end if;
  select coalesce(sum(amount_cents), 0) into _paid
    from public.settlements where transaction_id = _tx and reversed_at is null;
  update public.transactions
     set status = case
       when _paid >= _amount then 'paid'
       when _paid > 0 then 'partial'
       when _status in ('paid', 'partial') then 'pending'
       else _status
     end
   where id = _tx;
end;
$$;

create or replace function public.settlements_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _tx record;
  _paid bigint;
begin
  select * into _tx from public.transactions where id = new.transaction_id;
  if _tx.org_id <> new.org_id then
    raise exception 'Baixa e título pertencem a organizações diferentes.';
  end if;
  if not exists (select 1 from public.financial_accounts where id = new.account_id and org_id = new.org_id) then
    raise exception 'Conta financeira inválida para esta organização.';
  end if;
  if tg_op = 'INSERT' then
    if _tx.status in ('canceled', 'renegotiated') then
      raise exception 'Não é possível registrar baixa em lançamento cancelado ou renegociado.';
    end if;
    select coalesce(sum(amount_cents), 0) into _paid
      from public.settlements where transaction_id = new.transaction_id and reversed_at is null;
    if _paid + new.amount_cents > _tx.amount_cents then
      raise exception 'O valor da baixa (% centavos) excede o saldo em aberto (% centavos).',
        new.amount_cents, _tx.amount_cents - _paid;
    end if;
  else
    -- após criada, a baixa só pode ser estornada ou conciliada; valores não mudam
    if new.amount_cents <> old.amount_cents or new.transaction_id <> old.transaction_id
       or new.account_id <> old.account_id or new.paid_at <> old.paid_at then
      raise exception 'Baixas não podem ser alteradas. Estorne e registre novamente.';
    end if;
    if old.reversed_at is not null and new.reversed_at is null then
      raise exception 'Um estorno não pode ser desfeito.';
    end if;
  end if;
  return new;
end;
$$;

create trigger settlements_guard before insert or update on public.settlements
  for each row execute function public.settlements_guard();

create or replace function public.settlements_after()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_transaction_status(new.transaction_id);
  return new;
end;
$$;

create trigger settlements_after after insert or update on public.settlements
  for each row execute function public.settlements_after();

create or replace function public.transactions_guard()
returns trigger
language plpgsql
as $$
declare
  _paid bigint;
begin
  if tg_op = 'UPDATE' then
    select coalesce(sum(amount_cents), 0) into _paid
      from public.settlements where transaction_id = new.id and reversed_at is null;
    if new.amount_cents < _paid then
      raise exception 'O valor não pode ser menor que o total já baixado (% centavos).', _paid;
    end if;
    if new.direction <> old.direction then
      raise exception 'Não é possível inverter a natureza de um lançamento.';
    end if;
    if new.status = 'canceled' and old.status <> 'canceled' then
      if _paid > 0 then
        raise exception 'Estorne as baixas antes de cancelar o lançamento.';
      end if;
      new.canceled_at := coalesce(new.canceled_at, now());
    end if;
    if old.status = 'canceled' and new.status <> 'canceled' then
      raise exception 'Lançamentos cancelados não podem ser reativados. Crie um novo lançamento.';
    end if;
    -- recalcula situação quando o valor muda
    if new.status not in ('canceled', 'renegotiated', 'planned') then
      new.status := case
        when _paid >= new.amount_cents then 'paid'
        when _paid > 0 then 'partial'
        else case when new.status in ('paid', 'partial') then 'pending' else new.status end
      end;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger transactions_guard before update on public.transactions
  for each row execute function public.transactions_guard();

create or replace function public.transfers_guard()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.financial_accounts
         where id in (new.from_account_id, new.to_account_id) and org_id = new.org_id) <> 2 then
      raise exception 'Contas inválidas para esta organização.';
    end if;
  else
    if new.amount_cents <> old.amount_cents or new.from_account_id <> old.from_account_id
       or new.to_account_id <> old.to_account_id or new.date <> old.date then
      raise exception 'Transferências não podem ser alteradas. Estorne e registre novamente.';
    end if;
    if old.reversed_at is not null and new.reversed_at is null then
      raise exception 'Um estorno não pode ser desfeito.';
    end if;
  end if;
  return new;
end;
$$;

create trigger transfers_guard before insert or update on public.transfers
  for each row execute function public.transfers_guard();

create trigger financial_accounts_updated_at before update on public.financial_accounts
  for each row execute function public.set_updated_at();
create trigger recurring_rules_updated_at before update on public.recurring_rules
  for each row execute function public.set_updated_at();

-- Saldos por conta (regime de caixa) — respeita RLS de quem consulta
create view public.account_balances with (security_invoker = true) as
select
  a.id as account_id,
  a.org_id,
  a.opening_balance_cents
  + coalesce((
      select sum(case when t.direction = 'in' then s.amount_cents else -s.amount_cents end)
      from public.settlements s join public.transactions t on t.id = s.transaction_id
      where s.account_id = a.id and s.reversed_at is null
    ), 0)
  + coalesce((select sum(amount_cents) from public.transfers where to_account_id = a.id and reversed_at is null), 0)
  - coalesce((select sum(amount_cents) from public.transfers where from_account_id = a.id and reversed_at is null), 0)
  as balance_cents
from public.financial_accounts a;

-- Auditoria
create trigger audit_financial_accounts after insert or update or delete on public.financial_accounts
  for each row execute function public.audit_trigger();
create trigger audit_categories after insert or update or delete on public.categories
  for each row execute function public.audit_trigger();
create trigger audit_transactions after insert or update or delete on public.transactions
  for each row execute function public.audit_trigger();
create trigger audit_settlements after insert or update or delete on public.settlements
  for each row execute function public.audit_trigger();
create trigger audit_transfers after insert or update or delete on public.transfers
  for each row execute function public.audit_trigger();
create trigger audit_recurring_rules after insert or update or delete on public.recurring_rules
  for each row execute function public.audit_trigger();
create trigger audit_budgets after insert or update or delete on public.budgets
  for each row execute function public.audit_trigger();
create trigger audit_goals after insert or update or delete on public.goals
  for each row execute function public.audit_trigger();
create trigger audit_allocation_rules after insert or update or delete on public.allocation_rules
  for each row execute function public.audit_trigger();


-- ================= 20261203000003_clients_contracts.sql =================
-- =====================================================================
-- AgencyFlow — Clientes, contratos e documentos
-- =====================================================================

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  company_name text not null check (length(trim(company_name)) > 0),
  contact_name text,
  document text, -- CPF ou CNPJ (somente dígitos)
  phone text,
  whatsapp text, -- formato E.164 sem "+", ex.: 5511999998888
  email text,
  address text,
  segment text,
  status text not null default 'active'
    check (status in ('active', 'negotiating', 'inactive', 'suspended', 'ended')),
  start_date date,
  end_date date,
  due_day int check (due_day between 1 and 31),
  payment_method text,
  account_manager_id uuid,
  notes text,
  -- preferências de comunicação financeira (LGPD / régua de cobrança)
  billing_paused boolean not null default false,
  billing_pause_reason text,
  negotiation_status text not null default 'none' check (negotiation_status in ('none', 'negotiating', 'disputed')),
  contact_opt_out boolean not null default false,
  preferred_channel text not null default 'whatsapp' check (preferred_channel in ('whatsapp', 'email', 'phone')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index clients_org_idx on public.clients (org_id);

create table public.client_interactions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  type text not null default 'note' check (type in ('note', 'call', 'meeting', 'email', 'whatsapp', 'billing', 'system')),
  content text not null,
  occurred_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index client_interactions_client_idx on public.client_interactions (client_id, occurred_at desc);

create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid not null references public.clients (id),
  title text not null,
  type text not null check (type in ('recurring', 'one_time')),
  services text[] not null default '{}',
  category_id uuid references public.categories (id),
  -- recorrente: valor mensal; pontual: valor total (dividido em parcelas)
  amount_cents bigint not null check (amount_cents > 0),
  installments int not null default 1 check (installments between 1 and 60),
  start_date date not null,
  end_date date,
  -- a partir de quando gerar mensalidades (evita títulos retroativos ao cadastrar contratos antigos)
  billing_start_date date,
  due_day int not null default 10 check (due_day between 1 and 31),
  payment_method text,
  account_id uuid references public.financial_accounts (id),
  adjustment_index text, -- IPCA, IGP-M, fixo...
  next_adjustment_date date,
  auto_renew boolean not null default false,
  renewal_notice_days int not null default 30,
  status text not null default 'active' check (status in ('draft', 'active', 'suspended', 'canceled', 'ended')),
  canceled_at date,
  cancel_reason text,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index contracts_org_idx on public.contracts (org_id);
create index contracts_client_idx on public.contracts (client_id);

-- Histórico: aditivos, reajustes, renovações, cancelamentos
create table public.contract_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  contract_id uuid not null references public.contracts (id) on delete cascade,
  type text not null check (type in ('created', 'amendment', 'adjustment', 'renewal', 'value_change', 'status_change', 'cancellation')),
  description text,
  old_amount_cents bigint,
  new_amount_cents bigint,
  old_end_date date,
  new_end_date date,
  effective_date date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index contract_events_contract_idx on public.contract_events (contract_id, created_at desc);

-- Documentos (contratos em PDF, comprovantes, notas fiscais, fotos...) — arquivo no Storage
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  entity_type text not null check (entity_type in (
    'client', 'contract', 'person', 'equipment', 'transaction', 'settlement', 'subscription', 'organization'
  )),
  entity_id uuid not null,
  kind text not null default 'file' check (kind in ('file', 'contract', 'receipt', 'invoice', 'photo', 'logo')),
  name text not null,
  storage_path text not null unique,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index documents_entity_idx on public.documents (org_id, entity_type, entity_id);

alter table public.transactions
  add constraint transactions_client_fk foreign key (client_id) references public.clients (id),
  add constraint transactions_contract_fk foreign key (contract_id) references public.contracts (id);
alter table public.recurring_rules
  add constraint recurring_rules_client_fk foreign key (client_id) references public.clients (id);

create trigger clients_updated_at before update on public.clients
  for each row execute function public.set_updated_at();
create trigger contracts_updated_at before update on public.contracts
  for each row execute function public.set_updated_at();

create trigger audit_clients after insert or update or delete on public.clients
  for each row execute function public.audit_trigger();
create trigger audit_contracts after insert or update or delete on public.contracts
  for each row execute function public.audit_trigger();
create trigger audit_contract_events after insert on public.contract_events
  for each row execute function public.audit_trigger();
create trigger audit_documents after insert or delete on public.documents
  for each row execute function public.audit_trigger();


-- ================= 20261203000004_people_assets_tools.sql =================
-- =====================================================================
-- AgencyFlow — Pessoas, equipamentos (patrimônio) e ferramentas/assinaturas
-- =====================================================================

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  unique (org_id, name)
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  full_name text not null check (length(trim(full_name)) > 0),
  role_title text,
  department_id uuid references public.departments (id),
  phone text,
  email text,
  hire_date date,
  termination_date date,
  employment_type text not null default 'clt'
    check (employment_type in ('clt', 'pj', 'freelancer', 'intern', 'partner')),
  skills text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'vacation', 'leave', 'terminated')),
  weekly_capacity_hours numeric(5, 1) not null default 40,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index people_org_idx on public.people (org_id);

-- Dados sensíveis de remuneração isolados em tabela própria com RLS mais restrito
create table public.people_compensation (
  person_id uuid primary key references public.people (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  base_pay_cents bigint not null default 0 check (base_pay_cents >= 0),
  pay_day int not null default 5 check (pay_day between 1 and 31),
  benefits_cents bigint not null default 0 check (benefits_cents >= 0),
  benefits_description text,
  -- dados de pagamento (PIX/banco) criptografados na aplicação (AES-256-GCM)
  payment_info_encrypted text,
  generate_payroll boolean not null default true,
  payroll_start_date date,
  updated_at timestamptz not null default now()
);

create table public.compensation_history (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  base_pay_cents bigint not null,
  benefits_cents bigint not null default 0,
  effective_date date not null,
  reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.time_off (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  type text not null check (type in ('vacation', 'absence', 'sick_leave', 'day_off', 'other')),
  start_date date not null,
  end_date date not null,
  status text not null default 'approved' check (status in ('requested', 'approved', 'rejected')),
  notes text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  client_id uuid references public.clients (id),
  date date not null,
  hours numeric(5, 2) not null check (hours > 0 and hours <= 24),
  description text,
  created_at timestamptz not null default now()
);
create index time_entries_person_idx on public.time_entries (person_id, date);

-- Distribuição da equipe entre clientes (capacidade operacional)
create table public.client_assignments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  role text,
  monthly_hours numeric(6, 1) not null default 0,
  created_at timestamptz not null default now(),
  unique (person_id, client_id)
);

alter table public.memberships
  add constraint memberships_person_fk foreign key (person_id) references public.people (id) on delete set null;
alter table public.clients
  add constraint clients_manager_fk foreign key (account_manager_id) references public.people (id) on delete set null;
alter table public.transactions
  add constraint transactions_person_fk foreign key (person_id) references public.people (id),
  add constraint transactions_responsible_fk foreign key (responsible_person_id) references public.people (id);
alter table public.recurring_rules
  add constraint recurring_rules_person_fk foreign key (person_id) references public.people (id);

-- ---------------------------------------------------------------------
-- Equipamentos
-- ---------------------------------------------------------------------
create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  asset_code text not null,
  name text not null,
  category text not null,
  brand text,
  model text,
  serial_number text,
  acquired_at date,
  acquisition_cents bigint not null default 0 check (acquisition_cents >= 0),
  warranty_until date,
  useful_life_months int not null default 60 check (useful_life_months > 0),
  residual_percent numeric(5, 2) not null default 10 check (residual_percent between 0 and 100),
  condition text not null default 'good' check (condition in ('new', 'good', 'fair', 'poor')),
  location text,
  responsible_person_id uuid references public.people (id) on delete set null,
  status text not null default 'available' check (status in (
    'available', 'in_use', 'loaned', 'maintenance', 'damaged', 'lost', 'sold', 'discarded'
  )),
  maintenance_interval_days int,
  next_maintenance_at date,
  purchase_transaction_id uuid references public.transactions (id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, asset_code)
);

create table public.equipment_maintenance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  equipment_id uuid not null references public.equipment (id) on delete cascade,
  date date not null,
  type text not null default 'corrective' check (type in ('preventive', 'corrective')),
  description text not null,
  provider text,
  cost_cents bigint not null default 0 check (cost_cents >= 0),
  transaction_id uuid references public.transactions (id),
  created_at timestamptz not null default now()
);

create table public.equipment_loans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  equipment_id uuid not null references public.equipment (id) on delete cascade,
  person_id uuid references public.people (id) on delete set null,
  borrower_name text,
  loaned_at date not null,
  due_back_at date,
  returned_at date,
  notes text,
  created_at timestamptz not null default now()
);

alter table public.transactions
  add constraint transactions_equipment_fk foreign key (equipment_id) references public.equipment (id);

-- ---------------------------------------------------------------------
-- Ferramentas e assinaturas (nunca armazenar senhas aqui)
-- ---------------------------------------------------------------------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  category text not null,
  vendor text,
  plan text,
  amount_cents bigint not null check (amount_cents >= 0), -- na moeda da cobrança
  currency text not null default 'BRL' check (currency in ('BRL', 'USD', 'EUR')),
  fx_rate numeric(10, 4) not null default 1 check (fx_rate > 0), -- cotação manual para R$
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'quarterly', 'yearly')),
  next_renewal_at date not null,
  seats int not null default 1 check (seats >= 0),
  seats_used int not null default 1 check (seats_used >= 0),
  user_person_ids uuid[] not null default '{}',
  payment_method text,
  account_id uuid references public.financial_accounts (id),
  category_id uuid references public.categories (id),
  responsible_person_id uuid references public.people (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'trial', 'paused', 'canceled')),
  usage_level text not null default 'medium' check (usage_level in ('high', 'medium', 'low')),
  generate_expenses boolean not null default true,
  canceled_at date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.transactions
  add constraint transactions_subscription_fk foreign key (subscription_id) references public.subscriptions (id);

create trigger people_updated_at before update on public.people
  for each row execute function public.set_updated_at();
create trigger people_compensation_updated_at before update on public.people_compensation
  for each row execute function public.set_updated_at();
create trigger equipment_updated_at before update on public.equipment
  for each row execute function public.set_updated_at();
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

create trigger audit_people after insert or update or delete on public.people
  for each row execute function public.audit_trigger();
create trigger audit_people_compensation after insert or update or delete on public.people_compensation
  for each row execute function public.audit_trigger();
create trigger audit_time_off after insert or update or delete on public.time_off
  for each row execute function public.audit_trigger();
create trigger audit_client_assignments after insert or update or delete on public.client_assignments
  for each row execute function public.audit_trigger();
create trigger audit_equipment after insert or update or delete on public.equipment
  for each row execute function public.audit_trigger();
create trigger audit_equipment_maintenance after insert or update or delete on public.equipment_maintenance
  for each row execute function public.audit_trigger();
create trigger audit_equipment_loans after insert or update or delete on public.equipment_loans
  for each row execute function public.audit_trigger();
create trigger audit_subscriptions after insert or update or delete on public.subscriptions
  for each row execute function public.audit_trigger();


-- ================= 20261203000005_billing_notifications.sql =================
-- =====================================================================
-- AgencyFlow — Régua de cobrança (WhatsApp), feriados e notificações
-- =====================================================================

create table public.billing_settings (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  enabled boolean not null default false, -- controle geral de todas as automações
  mode text not null default 'simulation' check (mode in ('simulation', 'api')),
  require_approval boolean not null default true,
  business_hours_start time not null default '09:00',
  business_hours_end time not null default '18:00',
  skip_weekends boolean not null default true,
  skip_holidays boolean not null default true,
  max_messages_per_client_week int not null default 2 check (max_messages_per_client_week between 1 and 14),
  min_hours_between_messages int not null default 48 check (min_hours_between_messages between 1 and 336),
  tone text not null default 'cordial' check (tone in ('cordial', 'formal', 'consultivo', 'humanizado', 'objetivo')),
  use_ai_personalization boolean not null default false,
  sender_name text,
  updated_at timestamptz not null default now()
);

create table public.billing_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  offset_days int not null check (offset_days between -30 and 90), -- negativo = antes do vencimento
  template text not null,
  -- nome do modelo aprovado na Meta (obrigatório para mensagens iniciadas pela empresa via API)
  wa_template_name text,
  wa_template_language text not null default 'pt_BR',
  handoff_to_human boolean not null default false,
  active boolean not null default true,
  position int not null default 0,
  unique (org_id, offset_days)
);

create table public.billing_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid not null references public.clients (id),
  transaction_id uuid not null references public.transactions (id),
  step_id uuid references public.billing_steps (id) on delete set null,
  step_name text,
  offset_days int,
  scheduled_for timestamptz not null,
  status text not null default 'scheduled' check (status in (
    'scheduled', 'awaiting_approval', 'approved', 'sending', 'sent', 'delivered', 'read',
    'failed', 'canceled', 'simulated', 'handed_off', 'manual_sent'
  )),
  phone text,
  body text not null,
  -- idempotência: um envio por título + etapa
  idempotency_key text not null,
  provider_message_id text,
  error text,
  cancel_reason text,
  attempts int not null default 0,
  approved_by uuid,
  approved_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, idempotency_key)
);
create index billing_messages_status_idx on public.billing_messages (org_id, status, scheduled_for);
create index billing_messages_provider_idx on public.billing_messages (provider_message_id);

-- Somente quem tem billing.approve pode aprovar envios
create or replace function public.billing_messages_guard()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null
     and new.status = 'approved' and old.status is distinct from 'approved'
     and not public.has_perm(new.org_id, 'billing.approve') then
    raise exception 'Você não tem permissão para aprovar envios de cobrança.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger billing_messages_guard before update on public.billing_messages
  for each row execute function public.billing_messages_guard();

-- Feriados (org_id nulo = feriado nacional; também é possível cadastrar feriados locais)
create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations (id) on delete cascade,
  date date not null,
  name text not null
);
create unique index holidays_unique_idx on public.holidays (coalesce(org_id, '00000000-0000-0000-0000-000000000000'::uuid), date);

-- ---------------------------------------------------------------------
-- Central de notificações
-- ---------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  type text not null,
  severity text not null default 'info' check (severity in ('info', 'success', 'warning', 'danger')),
  title text not null,
  body text,
  link text,
  required_perm text, -- notificação visível apenas a quem possui esta permissão
  user_id uuid references auth.users (id) on delete cascade, -- nulo = toda a equipe autorizada
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  unique (org_id, dedupe_key)
);
create index notifications_org_idx on public.notifications (org_id, created_at desc);

create table public.notification_reads (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

create table public.notification_settings (
  org_id uuid not null references public.organizations (id) on delete cascade,
  type text not null,
  enabled boolean not null default true,
  lead_days int not null default 3 check (lead_days between 0 and 120),
  primary key (org_id, type)
);

create trigger billing_settings_updated_at before update on public.billing_settings
  for each row execute function public.set_updated_at();

create trigger audit_billing_settings after insert or update on public.billing_settings
  for each row execute function public.audit_trigger();
create trigger audit_billing_steps after insert or update or delete on public.billing_steps
  for each row execute function public.audit_trigger();
create trigger audit_billing_messages after update on public.billing_messages
  for each row when (old.status is distinct from new.status)
  execute function public.audit_trigger();


-- ================= 20261203000006_rls.sql =================
-- =====================================================================
-- AgencyFlow — Row Level Security
-- O backend (Supabase/PostgREST) aplica estas regras em TODAS as consultas
-- feitas com a sessão do usuário. A interface apenas espelha as permissões.
-- =====================================================================

create or replace function public.is_owner(_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships
    where org_id = _org and user_id = auth.uid() and role = 'owner' and active
  );
$$;

-- Pessoas vinculadas ao usuário logado (acesso do colaborador às próprias informações)
create or replace function public.my_person_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.people where user_id = auth.uid()
  union
  select person_id from public.memberships where user_id = auth.uid() and active and person_id is not null;
$$;

-- Políticas padrão (select = permissão de leitura; insert/update = permissão de edição)
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('financial_accounts',   'finance.view',       'finance.edit',       false),
      ('transactions',         'finance.view',       'finance.edit',       false),
      ('settlements',          'finance.view',       'finance.edit',       false),
      ('transfers',            'finance.view',       'finance.edit',       false),
      ('recurring_rules',      'finance.view',       'finance.edit',       true),
      ('budgets',              'finance.view',       'finance.edit',       true),
      ('goals',                'finance.view',       'finance.edit',       true),
      ('allocation_rules',     'finance.view',       'finance.edit',       true),
      ('clients',              'clients.view',       'clients.edit',       false),
      ('client_interactions',  'clients.view',       'clients.edit',       true),
      ('contracts',            'contracts.view',     'contracts.edit',     false),
      ('contract_events',      'contracts.view',     'contracts.edit',     false),
      ('people',               'people.view',        'people.edit',        false),
      ('time_off',             'people.view',        'people.edit',        true),
      ('time_entries',         'people.view',        'people.edit',        true),
      ('client_assignments',   'people.view',        'people.edit',        true),
      ('equipment',            'equipment.view',     'equipment.edit',     false),
      ('equipment_maintenance','equipment.view',     'equipment.edit',     true),
      ('equipment_loans',      'equipment.view',     'equipment.edit',     true),
      ('subscriptions',        'subscriptions.view', 'subscriptions.edit', false),
      ('billing_settings',     'billing.view',       'billing.manage',     false),
      ('billing_steps',        'billing.view',       'billing.manage',     true),
      ('billing_messages',     'billing.view',       'billing.manage',     false),
      ('people_compensation',  'people.compensation','people.compensation',false),
      ('compensation_history', 'people.compensation','people.compensation',false)
    ) as t (tbl, vperm, eperm, allow_delete)
  loop
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.has_perm(org_id, %L))',
      r.tbl || '_select', r.tbl, r.vperm);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.has_perm(org_id, %L))',
      r.tbl || '_insert', r.tbl, r.eperm);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.has_perm(org_id, %L)) with check (public.has_perm(org_id, %L))',
      r.tbl || '_update', r.tbl, r.eperm, r.eperm);
    if r.allow_delete then
      execute format(
        'create policy %I on public.%I for delete to authenticated using (public.has_perm(org_id, %L))',
        r.tbl || '_delete', r.tbl, r.eperm);
    end if;
  end loop;
end;
$$;

-- Aprovação de envios por quem tem billing.approve (mesmo sem billing.manage)
create policy billing_messages_approve on public.billing_messages for update to authenticated
  using (public.has_perm(org_id, 'billing.approve'))
  with check (public.has_perm(org_id, 'billing.approve'));

-- Interações registradas pela equipe de cobrança
create policy client_interactions_billing_insert on public.client_interactions for insert to authenticated
  with check (public.has_perm(org_id, 'billing.manage'));

-- Categorias: leitura para quem lida com finanças, contratos ou assinaturas
alter table public.categories enable row level security;
create policy categories_select on public.categories for select to authenticated using (
  public.has_perm(org_id, 'finance.view') or public.has_perm(org_id, 'contracts.view')
  or public.has_perm(org_id, 'subscriptions.view') or public.has_perm(org_id, 'equipment.edit')
);
create policy categories_insert on public.categories for insert to authenticated
  with check (public.has_perm(org_id, 'finance.edit'));
create policy categories_update on public.categories for update to authenticated
  using (public.has_perm(org_id, 'finance.edit')) with check (public.has_perm(org_id, 'finance.edit'));

-- ---------------------------------------------------------------------
-- Acesso do colaborador às próprias informações
-- ---------------------------------------------------------------------
create policy people_self_select on public.people for select to authenticated
  using (id in (select public.my_person_ids()));
create policy people_compensation_self_select on public.people_compensation for select to authenticated
  using (person_id in (select public.my_person_ids()));
create policy time_off_self_select on public.time_off for select to authenticated
  using (person_id in (select public.my_person_ids()));
create policy time_off_self_insert on public.time_off for insert to authenticated
  with check (person_id in (select public.my_person_ids()) and status = 'requested');
create policy time_entries_self_all on public.time_entries for all to authenticated
  using (person_id in (select public.my_person_ids()))
  with check (person_id in (select public.my_person_ids()));
create policy client_assignments_self_select on public.client_assignments for select to authenticated
  using (person_id in (select public.my_person_ids()));
create policy clients_assigned_select on public.clients for select to authenticated
  using (id in (select client_id from public.client_assignments where person_id in (select public.my_person_ids())));
create policy equipment_self_select on public.equipment for select to authenticated
  using (responsible_person_id in (select public.my_person_ids()));
create policy equipment_loans_self_select on public.equipment_loans for select to authenticated
  using (person_id in (select public.my_person_ids()));

-- ---------------------------------------------------------------------
-- Organização, perfis e vínculos
-- ---------------------------------------------------------------------
alter table public.organizations enable row level security;
create policy organizations_select on public.organizations for select to authenticated
  using (public.is_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_perm(id, 'settings.manage')) with check (public.has_perm(id, 'settings.manage'));
create policy organizations_delete_demo on public.organizations for delete to authenticated
  using (is_demo and public.is_owner(id));

alter table public.profiles enable row level security;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or exists (
    select 1 from public.memberships mine
    join public.memberships theirs on theirs.org_id = mine.org_id
    where mine.user_id = auth.uid() and mine.active and theirs.user_id = profiles.id
  )
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

alter table public.memberships enable row level security;
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.has_perm(org_id, 'users.manage'));
create policy memberships_insert on public.memberships for insert to authenticated
  with check (public.has_perm(org_id, 'users.manage') and (role <> 'owner' or public.is_owner(org_id)));
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_perm(org_id, 'users.manage'))
  with check (public.has_perm(org_id, 'users.manage') and (role <> 'owner' or public.is_owner(org_id)));
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.has_perm(org_id, 'users.manage'));

alter table public.audit_logs enable row level security;
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (public.has_perm(org_id, 'audit.view'));

-- ---------------------------------------------------------------------
-- Documentos: leitura/escrita conforme o módulo da entidade
-- ---------------------------------------------------------------------
create or replace function public.can_access_entity(_org uuid, _entity text, _write boolean)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_perm(_org, case _entity
    when 'client' then case when _write then 'clients.edit' else 'clients.view' end
    when 'contract' then case when _write then 'contracts.edit' else 'contracts.view' end
    when 'person' then case when _write then 'people.edit' else 'people.view' end
    when 'equipment' then case when _write then 'equipment.edit' else 'equipment.view' end
    when 'transaction' then case when _write then 'finance.edit' else 'finance.view' end
    when 'settlement' then case when _write then 'finance.edit' else 'finance.view' end
    when 'subscription' then case when _write then 'subscriptions.edit' else 'subscriptions.view' end
    when 'organization' then case when _write then 'settings.manage' else 'dashboard.view' end
    else 'settings.manage'
  end);
$$;

alter table public.documents enable row level security;
create policy documents_select on public.documents for select to authenticated using (
  public.can_access_entity(org_id, entity_type, false)
  or (entity_type = 'organization' and public.is_member(org_id))
  or (entity_type = 'person' and entity_id in (select public.my_person_ids()))
);
create policy documents_insert on public.documents for insert to authenticated
  with check (public.can_access_entity(org_id, entity_type, true));
create policy documents_delete on public.documents for delete to authenticated
  using (public.can_access_entity(org_id, entity_type, true));

-- ---------------------------------------------------------------------
-- Cadastros auxiliares
-- ---------------------------------------------------------------------
alter table public.departments enable row level security;
create policy departments_select on public.departments for select to authenticated using (public.is_member(org_id));
create policy departments_write on public.departments for all to authenticated
  using (public.has_perm(org_id, 'people.edit')) with check (public.has_perm(org_id, 'people.edit'));

alter table public.holidays enable row level security;
create policy holidays_select on public.holidays for select to authenticated
  using (org_id is null or public.is_member(org_id));
create policy holidays_write on public.holidays for all to authenticated
  using (org_id is not null and public.has_perm(org_id, 'settings.manage'))
  with check (org_id is not null and public.has_perm(org_id, 'settings.manage'));

alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (
  public.is_member(org_id)
  and (user_id is null or user_id = auth.uid())
  and (required_perm is null or public.has_perm(org_id, required_perm))
);
create policy notifications_insert on public.notifications for insert to authenticated
  with check (public.is_member(org_id));
create policy notifications_delete on public.notifications for delete to authenticated
  using (public.has_perm(org_id, 'settings.manage'));

alter table public.notification_reads enable row level security;
create policy notification_reads_own on public.notification_reads for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.notification_settings enable row level security;
create policy notification_settings_select on public.notification_settings for select to authenticated
  using (public.is_member(org_id));
create policy notification_settings_write on public.notification_settings for all to authenticated
  using (public.has_perm(org_id, 'settings.manage')) with check (public.has_perm(org_id, 'settings.manage'));


-- ================= 20261203000007_functions_storage.sql =================
-- =====================================================================
-- AgencyFlow — Criação de organização, padrões iniciais, feriados e Storage
-- =====================================================================

create or replace function public.seed_org_defaults(_org uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Categorias de receita
  insert into public.categories (org_id, kind, name, dre_group, is_pass_through, system_key) values
    (_org, 'in', 'Mensalidades de clientes', 'revenue', false, 'monthly_fee'),
    (_org, 'in', 'Contratos recorrentes', 'revenue', false, 'recurring_contract'),
    (_org, 'in', 'Serviços avulsos', 'revenue', false, 'one_time_service'),
    (_org, 'in', 'Gestão de redes sociais', 'revenue', false, null),
    (_org, 'in', 'Gestão de tráfego pago', 'revenue', false, null),
    (_org, 'in', 'Produção audiovisual', 'revenue', false, null),
    (_org, 'in', 'Criação de identidade visual', 'revenue', false, null),
    (_org, 'in', 'Desenvolvimento de sites', 'revenue', false, null),
    (_org, 'in', 'Consultorias', 'revenue', false, null),
    (_org, 'in', 'Outros serviços', 'revenue', false, null),
    (_org, 'in', 'Rendimentos financeiros', 'other_revenue', false, null),
    (_org, 'in', 'Verba de mídia de clientes', 'revenue', true, 'pass_through_in')
  on conflict do nothing;

  -- Categorias de despesa
  insert into public.categories (org_id, kind, name, dre_group, is_fixed, is_personnel, is_tools, is_pass_through, system_key) values
    (_org, 'out', 'Salários', 'operating', true, true, false, false, 'payroll'),
    (_org, 'out', 'Freelancers', 'direct_cost', false, true, false, false, 'freelancers'),
    (_org, 'out', 'Pró-labore', 'administrative', true, true, false, false, 'prolabore'),
    (_org, 'out', 'Comissões', 'direct_cost', false, true, false, false, 'commissions'),
    (_org, 'out', 'Bonificações', 'operating', false, true, false, false, 'bonus'),
    (_org, 'out', 'Encargos trabalhistas', 'operating', true, true, false, false, 'payroll_taxes'),
    (_org, 'out', 'Benefícios', 'operating', true, true, false, false, 'benefits'),
    (_org, 'out', 'Softwares', 'operating', true, false, true, false, 'software'),
    (_org, 'out', 'Inteligência artificial', 'operating', true, false, true, false, 'ai_tools'),
    (_org, 'out', 'Assinaturas', 'operating', true, false, true, false, 'subscriptions'),
    (_org, 'out', 'Equipamentos', 'investment', false, false, false, false, 'equipment'),
    (_org, 'out', 'Manutenção', 'operating', false, false, false, false, 'maintenance'),
    (_org, 'out', 'Internet', 'administrative', true, false, false, false, null),
    (_org, 'out', 'Telefonia', 'administrative', true, false, false, false, null),
    (_org, 'out', 'Transporte', 'operating', false, false, false, false, null),
    (_org, 'out', 'Alimentação', 'operating', false, false, false, false, null),
    (_org, 'out', 'Aluguel', 'administrative', true, false, false, false, null),
    (_org, 'out', 'Contabilidade', 'administrative', true, false, false, false, null),
    (_org, 'out', 'Impostos', 'deduction', false, false, false, false, 'taxes'),
    (_org, 'out', 'Publicidade', 'operating', false, false, false, false, null),
    (_org, 'out', 'Tarifas bancárias', 'financial', false, false, false, false, 'bank_fees'),
    (_org, 'out', 'Cursos e treinamentos', 'operating', false, false, false, false, null),
    (_org, 'out', 'Mídia paga de clientes', 'direct_cost', false, false, false, true, 'pass_through_out'),
    (_org, 'out', 'Outras despesas', 'operating', false, false, false, false, null)
  on conflict do nothing;

  insert into public.departments (org_id, name)
  select _org, d from unnest(array[
    'Administração', 'Atendimento', 'Social Media', 'Design', 'Tráfego Pago', 'Produção Audiovisual',
    'Fotografia', 'Edição de Vídeo', 'Redação e Copywriting', 'Comercial'
  ]) as d
  on conflict do nothing;

  insert into public.financial_accounts (org_id, name, type)
  values (_org, 'Caixa da empresa', 'cash');

  insert into public.allocation_rules (org_id, name, percent, position) values
    (_org, 'Reserva para impostos', 15, 1),
    (_org, 'Operação', 50, 2),
    (_org, 'Reinvestimento', 15, 3),
    (_org, 'Distribuição de lucros', 20, 4);

  insert into public.billing_settings (org_id) values (_org) on conflict do nothing;

  insert into public.billing_steps (org_id, name, offset_days, position, handoff_to_human, template) values
    (_org, 'Lembrete preventivo', -3, 1, false,
     E'Olá, [nome]! Tudo bem?\n\nPassando apenas para lembrar que a mensalidade referente aos nossos serviços de marketing tem vencimento no dia [data].\n\nCaso precise dos dados para pagamento, estamos à disposição.\n\nObrigado pela parceria!'),
    (_org, 'Aviso de vencimento', 0, 2, false,
     E'Olá, [nome]! Tudo bem?\n\nHoje é a data de vencimento da mensalidade referente aos nossos serviços de marketing.\n\nPara facilitar, seguem os dados de pagamento:\n\n[dados de pagamento]\n\nCaso já tenha realizado o pagamento, pode desconsiderar esta mensagem.\n\nAgradecemos pela parceria!'),
    (_org, 'Lembrete amigável', 3, 3, false,
     E'Olá, [nome]! Como vai?\n\nIdentificamos que o pagamento referente à mensalidade de [mês] ainda não consta em nosso controle financeiro.\n\nPode ser apenas uma questão de atualização. Caso já tenha realizado o pagamento, pedimos que desconsidere este lembrete.\n\nSe precisar de alguma informação, estamos à disposição.'),
    (_org, 'Acompanhamento financeiro', 7, 4, false,
     E'Olá, [nome]! Tudo bem?\n\nEstamos organizando nosso fechamento financeiro e gostaríamos de confirmar se existe alguma previsão para o pagamento da mensalidade referente a [mês].\n\nCaso precise conversar conosco ou esclarecer alguma dúvida, estamos à disposição.\n\nObrigado pela atenção e pela parceria.'),
    (_org, 'Encaminhamento para atendimento humano', 15, 5, true,
     E'Mensalidade de [mês] de [nome] ([valor]) em aberto há 15 dias. Recomenda-se contato pessoal e cordial da equipe financeira.')
  on conflict do nothing;

  insert into public.notification_settings (org_id, type, lead_days) values
    (_org, 'overdue_receivables', 1),
    (_org, 'payables_due', 3),
    (_org, 'payroll_due', 3),
    (_org, 'subscription_renewal', 7),
    (_org, 'contract_ending', 30),
    (_org, 'contract_adjustment', 30),
    (_org, 'equipment_maintenance', 7),
    (_org, 'warranty_expiring', 30),
    (_org, 'loan_return', 2),
    (_org, 'low_balance', 30),
    (_org, 'budget_exceeded', 0),
    (_org, 'goal_reached', 0),
    (_org, 'automation_failure', 0),
    (_org, 'billing_handoff', 0)
  on conflict do nothing;
end;
$$;

-- Cria uma organização e torna o usuário atual proprietário
create or replace function public.create_organization(_name text, _is_demo boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.';
  end if;
  insert into public.organizations (name, is_demo)
  values (_name, _is_demo)
  returning id into _org;
  insert into public.memberships (org_id, user_id, role) values (_org, auth.uid(), 'owner');
  perform public.seed_org_defaults(_org);
  return _org;
end;
$$;

revoke all on function public.create_organization(text, boolean) from public, anon;
grant execute on function public.create_organization(text, boolean) to authenticated;
revoke all on function public.seed_org_defaults(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Feriados nacionais (inclui pontos facultativos de Carnaval e Corpus Christi)
-- ---------------------------------------------------------------------
insert into public.holidays (org_id, date, name)
select null, d::date, n
from (values
  ('2026-01-01','Confraternização Universal'), ('2026-02-16','Carnaval'), ('2026-02-17','Carnaval'),
  ('2026-04-03','Sexta-feira Santa'), ('2026-04-21','Tiradentes'), ('2026-05-01','Dia do Trabalho'),
  ('2026-06-04','Corpus Christi'), ('2026-09-07','Independência do Brasil'), ('2026-10-12','Nossa Senhora Aparecida'),
  ('2026-11-02','Finados'), ('2026-11-15','Proclamação da República'), ('2026-11-20','Dia Nacional de Zumbi e da Consciência Negra'),
  ('2026-12-25','Natal'),
  ('2027-01-01','Confraternização Universal'), ('2027-02-08','Carnaval'), ('2027-02-09','Carnaval'),
  ('2027-03-26','Sexta-feira Santa'), ('2027-04-21','Tiradentes'), ('2027-05-01','Dia do Trabalho'),
  ('2027-05-27','Corpus Christi'), ('2027-09-07','Independência do Brasil'), ('2027-10-12','Nossa Senhora Aparecida'),
  ('2027-11-02','Finados'), ('2027-11-15','Proclamação da República'), ('2027-11-20','Dia Nacional de Zumbi e da Consciência Negra'),
  ('2027-12-25','Natal'),
  ('2028-01-01','Confraternização Universal'), ('2028-02-28','Carnaval'), ('2028-02-29','Carnaval'),
  ('2028-04-14','Sexta-feira Santa'), ('2028-04-21','Tiradentes'), ('2028-05-01','Dia do Trabalho'),
  ('2028-06-15','Corpus Christi'), ('2028-09-07','Independência do Brasil'), ('2028-10-12','Nossa Senhora Aparecida'),
  ('2028-11-02','Finados'), ('2028-11-15','Proclamação da República'), ('2028-11-20','Dia Nacional de Zumbi e da Consciência Negra'),
  ('2028-12-25','Natal')
) as h (d, n)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Storage
--   documents (privado): <org_id>/<entity_type>/<entity_id>/<arquivo>
--   branding  (público): <org_id>/logo.*
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 20971520)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 2097152, array['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'])
on conflict (id) do nothing;

create or replace function public.storage_path_org(_name text)
returns uuid
language plpgsql
immutable
as $$
begin
  return (string_to_array(_name, '/'))[1]::uuid;
exception when others then
  return null;
end;
$$;

create policy documents_objects_select on storage.objects for select to authenticated using (
  bucket_id = 'documents'
  and exists (select 1 from public.documents d where d.storage_path = storage.objects.name)
);
create policy documents_objects_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'documents'
  and public.can_access_entity(public.storage_path_org(name), (string_to_array(name, '/'))[2], true)
);
create policy documents_objects_delete on storage.objects for delete to authenticated using (
  bucket_id = 'documents'
  and public.can_access_entity(public.storage_path_org(name), (string_to_array(name, '/'))[2], true)
);

create policy branding_objects_write on storage.objects for insert to authenticated with check (
  bucket_id = 'branding' and public.has_perm(public.storage_path_org(name), 'settings.manage')
);
create policy branding_objects_update on storage.objects for update to authenticated using (
  bucket_id = 'branding' and public.has_perm(public.storage_path_org(name), 'settings.manage')
);
create policy branding_objects_delete on storage.objects for delete to authenticated using (
  bucket_id = 'branding' and public.has_perm(public.storage_path_org(name), 'settings.manage')
);


-- ================= 20261203000008_app_functions.sql =================
-- =====================================================================
-- Funções auxiliares usadas pela aplicação
-- =====================================================================

-- Controles de cobrança do cliente para quem gerencia cobranças sem poder editar o cadastro.
-- Altera SOMENTE os campos de bloqueio da régua (a trilha de auditoria registra a mudança).
create or replace function public.update_client_billing_controls(
  _client uuid,
  _paused boolean,
  _reason text,
  _negotiation text,
  _opt_out boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _org uuid;
begin
  select org_id into _org from public.clients where id = _client;
  if _org is null then
    raise exception 'Cliente não encontrado.';
  end if;
  if not (public.has_perm(_org, 'billing.manage') or public.has_perm(_org, 'clients.edit')) then
    raise exception 'Você não tem permissão para esta operação.';
  end if;
  if _negotiation not in ('none', 'negotiating', 'disputed') then
    raise exception 'Situação de negociação inválida.';
  end if;
  update public.clients
     set billing_paused = _paused,
         billing_pause_reason = case when _paused then _reason else null end,
         negotiation_status = _negotiation,
         contact_opt_out = _opt_out
   where id = _client;
end;
$$;

revoke all on function public.update_client_billing_controls(uuid, boolean, text, text, boolean) from public;
grant execute on function public.update_client_billing_controls(uuid, boolean, text, text, boolean) to authenticated;

-- Registro de acesso a dado sensível (ex.: visualização dos dados bancários de um colaborador)
create or replace function public.log_sensitive_access(_org uuid, _entity text, _entity_id text, _action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_member(_org) then
    raise exception 'Acesso negado.';
  end if;
  insert into public.audit_logs (org_id, user_id, action, entity, entity_id)
  values (_org, auth.uid(), left(_action, 40), left(_entity, 60), left(_entity_id, 80));
end;
$$;

revoke all on function public.log_sensitive_access(uuid, text, text, text) from public;
grant execute on function public.log_sensitive_access(uuid, text, text, text) to authenticated;


-- ================= 20261203000009_backup_restore.sql =================
-- =====================================================================
-- AgencyFlow — Restauração de backup
-- A restauração SEMPRE cria uma organização nova (nunca sobrescreve dados reais)
-- e roda em uma única transação: ou tudo é restaurado, ou nada é gravado.
-- Os identificadores são gerados novamente pela aplicação antes do envio.
-- =====================================================================

-- Remove os cadastros padrão de uma organização recém-criada e vazia
create or replace function public.clear_org_defaults(_org uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner(_org) then
    raise exception 'Apenas o proprietário pode restaurar dados.';
  end if;
  if exists (select 1 from public.transactions where org_id = _org)
     or exists (select 1 from public.clients where org_id = _org)
     or exists (select 1 from public.people where org_id = _org) then
    raise exception 'A restauração só é permitida em uma organização vazia.';
  end if;
  delete from public.billing_steps where org_id = _org;
  delete from public.billing_settings where org_id = _org;
  delete from public.notification_settings where org_id = _org;
  delete from public.categories where org_id = _org;
  delete from public.allocation_rules where org_id = _org;
  delete from public.departments where org_id = _org;
  delete from public.financial_accounts where org_id = _org;
end;
$$;

revoke all on function public.clear_org_defaults(uuid) from public, anon;
grant execute on function public.clear_org_defaults(uuid) to authenticated;

-- Executada com as permissões de quem chama (RLS aplicado): a pessoa vira proprietária
-- da nova organização e só consegue gravar nela.
create or replace function public.restore_organization(_name text, _data jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  _org uuid;
  _t text;
  _rows jsonb;
  _tables text[] := array[
    'financial_accounts', 'categories', 'departments', 'clients', 'people', 'people_compensation',
    'compensation_history', 'client_assignments', 'time_off', 'time_entries', 'contracts', 'contract_events',
    'client_interactions', 'subscriptions', 'recurring_rules', 'equipment', 'transactions', 'settlements',
    'transfers', 'equipment_maintenance', 'equipment_loans', 'budgets', 'goals', 'allocation_rules',
    'billing_settings', 'billing_steps', 'billing_messages', 'notification_settings', 'holidays'
  ];
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.';
  end if;
  if coalesce(_data ->> 'format', '') <> 'agencyflow-backup' then
    raise exception 'Arquivo de backup inválido.';
  end if;

  _org := public.create_organization(_name, false);
  perform public.clear_org_defaults(_org);

  update public.organizations o
     set app_name = coalesce(nullif(_data #>> '{organization,app_name}', ''), o.app_name),
         primary_color = coalesce(nullif(_data #>> '{organization,primary_color}', ''), o.primary_color),
         document = _data #>> '{organization,document}',
         payment_instructions = _data #>> '{organization,payment_instructions}',
         settings = coalesce(_data #> '{organization,settings}', '{}'::jsonb)
   where o.id = _org;

  foreach _t in array _tables loop
    select jsonb_agg(r || jsonb_build_object('org_id', _org))
      into _rows
      from jsonb_array_elements(coalesce(_data -> 'tables' -> _t, '[]'::jsonb)) r;
    if _rows is not null then
      execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I, $1)', _t, _t)
        using _rows;
    end if;
  end loop;

  -- vínculos circulares e situações finais (aplicados após as baixas)
  update public.equipment e
     set purchase_transaction_id = (l ->> 'transaction_id')::uuid
    from jsonb_array_elements(coalesce(_data -> 'equipment_links', '[]'::jsonb)) l
   where e.id = (l ->> 'id')::uuid and e.org_id = _org;

  update public.transactions t
     set status = f ->> 'status',
         canceled_at = (f ->> 'canceled_at')::timestamptz,
         cancel_reason = f ->> 'cancel_reason'
    from jsonb_array_elements(coalesce(_data -> 'final_status', '[]'::jsonb)) f
   where t.id = (f ->> 'id')::uuid and t.org_id = _org;

  return _org;
end;
$$;

revoke all on function public.restore_organization(text, jsonb) from public, anon;
grant execute on function public.restore_organization(text, jsonb) to authenticated;


-- ================= 20261204000010_api_grants.sql =================
-- =====================================================================
-- AgencyFlow — Permissões explícitas da API (Data API)
-- Projetos novos do Supabase podem ser criados com "expor novas tabelas
-- automaticamente" desligado: as tabelas ficam sem GRANT para o papel
-- `authenticated` e toda leitura falha, mesmo com as políticas de RLS.
-- Os GRANTs abaixo apenas liberam o acesso à API; QUEM vê QUAIS linhas
-- continua definido pelo RLS (políticas da migração 006). O papel `anon`
-- (visitante não logado) continua sem acesso às tabelas.
-- =====================================================================

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

grant execute on all functions in schema public to authenticated, service_role;
-- função interna: só pode ser chamada por create_organization (security definer)
revoke execute on function public.seed_org_defaults(uuid) from authenticated;

-- tabelas e funções criadas em migrações futuras recebem as mesmas permissões
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;

