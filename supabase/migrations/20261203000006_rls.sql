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
