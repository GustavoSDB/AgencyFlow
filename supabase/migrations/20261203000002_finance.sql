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
