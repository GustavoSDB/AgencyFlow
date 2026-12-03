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
