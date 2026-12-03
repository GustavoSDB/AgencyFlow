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
