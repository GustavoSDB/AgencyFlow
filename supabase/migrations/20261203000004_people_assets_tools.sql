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
