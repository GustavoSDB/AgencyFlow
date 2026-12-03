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
