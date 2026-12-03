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
