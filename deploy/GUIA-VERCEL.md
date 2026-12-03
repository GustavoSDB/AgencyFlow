# Colocar o AgencyFlow no ar de graça (Vercel + Supabase)

Tempo estimado: 30 a 40 minutos. Custo: R$ 0.

Você vai precisar de três arquivos desta pasta do projeto:
- `deploy/schema-completo.sql`: cria todas as tabelas no banco.
- `.env.vercel`: as variáveis do sistema. Duas chaves secretas já vêm geradas. **Não compartilhe esse arquivo.**
- este guia.

---

## Parte 1 — Banco de dados (Supabase)

1. Crie uma conta em **https://supabase.com** (pode entrar com o GitHub ou o Google).
2. Clique em **New project** e preencha:
   - **Name:** `agencyflow`
   - **Database Password:** crie uma senha forte e guarde-a no seu gerenciador de senhas.
   - **Region:** *South America (São Paulo)*.
   - Plano: **Free**.
3. Espere uns 2 minutos até o projeto ficar pronto.
4. Crie as tabelas:
   1. No menu lateral, abra **SQL Editor** e clique em **New query**.
   2. Abra o arquivo `deploy/schema-completo.sql` no seu computador, copie **todo** o conteúdo e cole no editor.
   3. Clique em **Run**. Deve aparecer *Success. No rows returned*.
   4. Rode **uma vez só**. Se rodar de novo, aparecem erros de "already exists", mas nada se perde.
5. Pegue as chaves:
   1. Abra **Project Settings → API** (ou **Data API** / **API Keys**, conforme a versão do painel).
   2. Copie a **Project URL** para `NEXT_PUBLIC_SUPABASE_URL` no arquivo `.env.vercel`.
   3. Copie a **anon public** (ou *publishable*) para `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   4. Copie a **service_role** (ou *secret*) para `SUPABASE_SERVICE_ROLE_KEY`. Essa chave dá acesso total ao banco: nunca a envie para ninguém.

---

## Parte 2 — Publicar na Vercel

1. Crie uma conta em **https://vercel.com**, plano **Hobby** (grátis).
2. Abra o PowerShell **dentro da pasta `agencyflow`** e faça login. O navegador abre para você confirmar:
   ```powershell
   npx vercel login
   ```
3. Crie o projeto na Vercel, ainda sem publicar:
   ```powershell
   npx vercel link
   ```
   Responda às perguntas assim:
   - *Set up …?* → **Y**
   - *Which scope?* → a sua conta
   - *Link to existing project?* → **N**
   - *Project name?* → `agencyflow`, ou outro nome livre. O endereço será `https://NOME.vercel.app`.
4. Volte ao `.env.vercel` e preencha `NEXT_PUBLIC_SITE_URL` com esse endereço, por exemplo `https://agencyflow.vercel.app`.
5. Cadastre as variáveis:
   1. No site da Vercel, abra o projeto e vá em **Settings → Environment Variables**.
   2. Abra o arquivo `.env.vercel` no Bloco de Notas, copie as linhas `NOME=valor` (sem os comentários com `#`) e cole no primeiro campo **Key**. A Vercel separa todas as variáveis sozinha.
   3. Marque o ambiente **Production** e clique em **Save**.
6. Publique:
   ```powershell
   npx vercel --prod
   ```
   Ao final aparece o endereço de produção. Se ele for diferente do que você pôs em `NEXT_PUBLIC_SITE_URL`:
   1. Corrija a variável na Vercel.
   2. Rode `npx vercel --prod` de novo.

---

## Parte 3 — Ajustar o login no Supabase

1. No Supabase, abra **Authentication → URL Configuration** e configure:
   - **Site URL:** `https://NOME.vercel.app`
   - **Redirect URLs:** clique em *Add URL* e adicione `https://NOME.vercel.app/**`
2. **Crie a conta da pessoa.** O e-mail grátis do Supabase só entrega para membros da sua equipe no Supabase. Por isso, não use o cadastro pelo site.
   1. Abra **Authentication → Users → Add user → Create new user**.
   2. Informe o e-mail da pessoa e uma senha provisória.
   3. Marque **Auto Confirm User** e clique em **Create user**.
3. **Bloqueie cadastros de estranhos** depois de criar as contas que precisa. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**. Contas novas continuam podendo ser criadas pelo item 2 acima.

---

## Parte 4 — Primeiro acesso

1. Envie à pessoa o endereço `https://NOME.vercel.app`, o e-mail e a senha provisória, por um canal privado.
2. Ela faz login e informa o nome da agência. O sistema cria a organização com o plano de contas, as categorias e a régua de cobrança padrão.
3. Peça para ela trocar a senha em **Configurações → Minha conta**.
4. Para ela ver o sistema com dados fictícios antes de usar de verdade, use **Configurações → Dados → Criar ambiente de demonstração**. A demonstração fica separada dos dados reais e pode ser excluída depois.
5. **Para dar acesso a outra pessoa:**
   1. Crie a conta dela no Supabase, como na Parte 3, item 2.
   2. No sistema, abra **Configurações → Usuários → Convidar usuário** e informe o mesmo e-mail.
   3. Como a conta já existe, o acesso é liberado na hora, sem depender de e-mail.

No celular, abra o endereço no navegador e escolha **"Adicionar à tela inicial"**. O sistema passa a funcionar como um aplicativo.

---

## Como funciona no plano grátis

- **Rotina diária:** a Vercel chama a rotina uma vez por dia, entre 08:00 e 09:00 (horário de Brasília). Ela gera mensalidades e despesas recorrentes, marca vencidos e cria notificações.
- **Cobrança por WhatsApp:** fica em **modo simulação**.
  - O sistema prepara as mensagens e você aprova.
  - O botão **"Abrir conversa no WhatsApp"** abre a conversa com o texto pronto; o envio é feito por você.
  - Para planejar as mensagens na hora, use **Cobranças → Executar régua agora**.
- **Assistente IA:** funciona em modo local, sem custo, respondendo com os cálculos do próprio sistema. Para usar o Claude, cadastre `ANTHROPIC_API_KEY` na Vercel e publique de novo. Essa API é paga por uso.
- **Pausa do banco:** o Supabase grátis pausa o projeto depois de cerca de 7 dias sem nenhum acesso. Se acontecer, entre no painel e clique em **Restore**. Os dados são mantidos.
- **Backup:**
  - O plano grátis não oferece backups para baixar. Baixe um backup pelo sistema regularmente, em **Configurações → Dados → Baixar backup**.
  - A Vercel aceita envios de até 4,5 MB, então restaurar um backup maior que isso pelo site não funciona.

## Atualizar o sistema depois de uma mudança

Dentro da pasta `agencyflow`, rode:
```powershell
npx vercel --prod
```
Se a mudança incluir uma migração nova em `supabase/migrations`, rode o conteúdo dela no **SQL Editor** do Supabase **antes** de publicar.

## Se algo der errado

| Sintoma | O que verificar |
|---|---|
| Erro na publicação com "Hobby accounts are limited to daily cron jobs" | O `vercel.json` deve ter só a rotina `/api/cron/daily` |
| Página em branco ou erro 500 logo ao abrir | As variáveis na Vercel: confira se todas estão em *Production* e publique de novo |
| Login volta para a tela de login | **Site URL** e **Redirect URLs** no Supabase (Parte 3) |
| "Convites exigem a chave de serviço" | `SUPABASE_SERVICE_ROLE_KEY` na Vercel |
| Erros nos logs | Projeto na Vercel → **Logs** |
