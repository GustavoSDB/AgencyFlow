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
