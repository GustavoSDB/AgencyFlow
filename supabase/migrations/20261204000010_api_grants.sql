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
