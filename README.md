# AgencyFlow

Sistema administrativo e financeiro para agências de marketing. Reúne em um só lugar: financeiro, clientes, contratos, equipe, equipamentos, ferramentas, cobrança por WhatsApp, notificações, assistente com IA, relatórios e auditoria.

O sistema está em português do Brasil. Valores em R$, datas no formato DD/MM/AAAA e horário de Brasília (`America/Sao_Paulo`). O nome do aplicativo, o logotipo e a cor principal podem ser alterados em **Configurações → Empresa**.

---

## 1. Arquitetura

```
Navegador (PWA) ──► Next.js 16 (App Router, React 19)
                      ├─ Server Components: leitura com o cliente Supabase do usuário (RLS)
                      ├─ Server Actions (src/actions): toda escrita, validada com zod
                      ├─ Route Handlers (src/app/api): Excel, backup, cron, webhook WhatsApp
                      └─ src/proxy.ts: renova a sessão e protege as rotas
                            │
                            ▼
                     Supabase (Postgres + Auth + Storage)
                      ├─ RLS em todas as tabelas (has_perm / is_member / is_owner)
                      ├─ Triggers de integridade financeira e auditoria
                      └─ Funções SQL (criação de organização, restauração de backup)

Serviços externos (opcionais, sempre chamados pelo servidor):
  • Claude API (assistente e sugestão de texto)  • WhatsApp Business Cloud API (Meta)
```

**Princípios adotados**

- **Dinheiro em centavos inteiros** (`bigint` no banco, `number` inteiro no código). Nunca há soma em ponto flutuante. Moedas estrangeiras de ferramentas são guardadas com a cotação usada.
- **O banco é a fonte de verdade das permissões.** O RLS bloqueia o acesso mesmo que a interface falhe. A interface apenas espelha essas regras (`src/lib/auth/permissions.ts`).
- **Nenhuma chave sensível vai para o navegador.** Apenas `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e `NEXT_PUBLIC_SITE_URL` são públicas. A chave de serviço, a chave de criptografia, a da IA e as do WhatsApp ficam em módulos `server-only`.
- **Multiempresa.** Cada registro tem `org_id`. Um usuário pode participar de várias organizações e alterna entre elas no topo da tela.
- **Demonstração separada.** Os dados fictícios só existem em uma organização marcada como `is_demo = true`, criada pela própria aplicação. O banco nunca recebe dados de exemplo via `seed.sql`.

### Estrutura de pastas

| Pasta | Conteúdo |
|---|---|
| `src/app/(app)` | Telas autenticadas: visão geral, financeiro, clientes, contratos, pessoas, equipamentos, ferramentas, cobranças, relatórios, assistente, notificações, busca, configurações |
| `src/app/api` | `relatorios/excel`, `backup`, `cron/daily`, `cron/billing`, `whatsapp/webhook` |
| `src/actions` | Server Actions por módulo (`finance`, `clients`, `contracts`, `people`, `equipment`, `subscriptions`, `billing`, `settings`, `assistant`, `notifications`) |
| `src/lib/finance` | Razão (`ledger`), métricas, fluxo de caixa e projeção, DRE, planejamento e geração de recorrências (`schedule`) |
| `src/lib/billing` | Motor da régua (`engine`), verificação antes de enviar (`guard`), modelos e validação de texto (`templates`), cliente da API do WhatsApp |
| `src/lib/ai` | Assistente (Claude com ferramentas de consulta), modo sem IA (`fallback`) e personalização de mensagens |
| `src/lib/reports` | Montagem dos relatórios e formatação para CSV, PDF e Excel |
| `src/lib/backup` | Validação do backup e reatribuição de identificadores para restauração |
| `src/lib/demo` | Gerador do ambiente de demonstração |
| `supabase/migrations` | Esquema, RLS, triggers, funções e buckets |
| `tests` | Testes unitários (cálculos) e de integração (`tests/integration`, banco local) |

---

## 2. Modelo de dados

| Migração | Tabelas |
|---|---|
| `…01_core` | `organizations`, `profiles`, `memberships` (papel + permissões individuais), `audit_logs` |
| `…02_finance` | `financial_accounts`, `categories`, `transactions` (títulos a receber/pagar), `settlements` (baixas), `transfers`, `recurring_rules`, `budgets`, `goals`, `allocation_rules` |
| `…03_clients_contracts` | `clients`, `client_interactions`, `contracts`, `contract_events`, `documents` |
| `…04_people_assets_tools` | `departments`, `people`, `people_compensation`, `compensation_history`, `time_off`, `time_entries`, `client_assignments`, `equipment`, `equipment_maintenance`, `equipment_loans`, `subscriptions` |
| `…05_billing_notifications` | `billing_settings`, `billing_steps`, `billing_messages`, `holidays`, `notifications`, `notification_reads`, `notification_settings` |
| `…06_rls` | Políticas de acesso de todas as tabelas |
| `…07_functions_storage` | Funções auxiliares, buckets `documents` (privado) e `branding` (público, só logotipos) |
| `…08_app_functions` | `create_organization`, permissões padrão por papel, guardas |
| `…09_backup_restore` | `restore_organization`, `clear_org_defaults` |

**Conceito central:** toda receita e despesa é um **título** (`transactions`) com vencimento, competência, valor e situação. O pagamento é registrado em **baixas** (`settlements`), que podem ser parciais. O saldo das contas é calculado a partir das baixas e transferências, nunca digitado.

### Relações entre os módulos

```
clients ─┬─ contracts ── recurring_rules ──► transactions (a receber) ──► settlements ──► financial_accounts
         ├─ client_assignments ◄── people ── people_compensation ──► transactions (a pagar)
         ├─ client_interactions ◄── billing_messages ◄── billing_steps (régua)
         └─ rentabilidade = receitas − custos diretos − horas alocadas × custo/hora da equipe

subscriptions ──► transactions (a pagar)      equipment ──► transactions (compra) + depreciação gerencial
equipment_loans / subscriptions.user_person_ids ──► people
notifications ◄── vencimentos, inadimplência, renovações, manutenções, saldo, respostas no WhatsApp
audit_logs ◄── trigger em todas as tabelas sensíveis
```

---

## 3. Principais regras de negócio

**Financeiro**
- As recorrências (contratos, salários, ferramentas, regras manuais) geram títulos de forma **idempotente**: cada título tem uma `recurrence_key` única. Rodar a rotina de novo não duplica nada.
- As baixas são **imutáveis**. Para corrigir, a baixa é estornada (gera outra baixa com valor oposto e motivo). O banco impede baixar mais do que o saldo em aberto e impede baixar títulos cancelados ou renegociados.
- Títulos financeiros **não são excluídos**. Eles são cancelados, com motivo, e tudo fica registrado na auditoria. Não existem políticas de `DELETE` nas tabelas financeiras.
- A projeção de caixa considera o saldo atual mais os títulos em aberto até a data escolhida (30, 60 ou 90 dias). Títulos vencidos aparecem separados, como risco.
- A DRE é gerencial e por competência: receita bruta, deduções, custos diretos, despesas operacionais e administrativas, depreciação dos equipamentos e resultado.

**Contratos e clientes**
- Reajuste, pausa, encerramento e renovação geram eventos em `contract_events`.
- Mudanças de valor ou de data **cancelam e recriam apenas os títulos futuros em aberto**. O histórico pago é preservado.
- O mesmo vale para ferramentas: se mudar o ciclo, o dia de renovação ou a data, os títulos abertos são cancelados com o motivo "Datas de cobrança alteradas".

**Pessoas**
- A remuneração tem histórico. Os dados bancários e a chave PIX são criptografados com AES-256-GCM (`APP_ENCRYPTION_KEY`).
- Só quem tem `people.compensation` vê valores de remuneração. Os demais veem "Restrito".

**Ferramentas e assinaturas**
- O sistema **não armazena senhas** das ferramentas. Registra apenas o responsável, quem usa e o método de pagamento. As senhas devem ficar em um gerenciador de senhas da agência.

**Cobrança por WhatsApp (régua)**
- Cada etapa da régua define quantos dias antes ou depois do vencimento a mensagem sai e qual modelo usa.
- A régua planeja as mensagens com chave de idempotência `título:etapa`.
- Antes de cada envio, o sistema consulta de novo o título. A mensagem é **cancelada** se o título foi pago, cancelado ou negociado. É **adiada** se estiver fora do horário comercial, em fim de semana ou feriado, ou se ultrapassar o limite de mensagens por cliente. É **retida** se o cliente pediu para não receber mensagens.
- Por padrão, **toda mensagem exige aprovação** de quem tem `billing.approve`. O banco também impõe essa regra por trigger.
- A IA só sugere a redação. O texto sugerido é rejeitado se trouxer valores, datas ou percentuais novos, ou se oferecer desconto, parcelamento, perdão de juros ou promessas. Nada é salvo sem revisão humana.
- **Modo simulação** (padrão enquanto a API não está configurada): nada é enviado automaticamente.
  1. O botão "Abrir conversa no WhatsApp" abre o `wa.me` com o texto já preenchido. Antes de abrir, o sistema confere de novo se o título continua em aberto.
  2. A pessoa envia a mensagem pelo próprio WhatsApp.
  3. Depois, ela confirma no sistema que enviou.
- Quando o cliente responde "PARAR", "SAIR" ou "CANCELAR", o opt-out é registrado e as mensagens pendentes são canceladas. Qualquer resposta vira interação do cliente e gera uma notificação.

**Assistente IA**
- Responde apenas com dados que o usuário tem permissão de ver, consultados com a sessão dele (RLS).
- **Não altera dados, não envia mensagens, não oferece descontos e não inventa números.** Cita o período e o critério usados em cada resposta.
- Sem `ANTHROPIC_API_KEY`, funciona em **modo local**. Nesse modo, as perguntas frequentes são respondidas pelos mesmos cálculos do sistema e nenhum dado é enviado para fora.

**Permissões**

| Papel | Acesso padrão |
|---|---|
| Proprietário | Tudo, inclusive usuários e permissões |
| Administrador | Tudo, exceto gerenciar usuários |
| Financeiro | Financeiro, cobranças (inclusive aprovar), remunerações, relatórios, assistente |
| Gestor | Clientes, pessoas (sem remuneração), equipamentos, ferramentas (somente leitura) |
| Colaborador | Somente a própria área (`/minha-area`): dados, equipamentos e responsabilidades |

Cada permissão pode ser concedida ou retirada individualmente em **Configurações → Usuários**. Ninguém altera o próprio acesso, e só um proprietário promove outro proprietário.

**Auditoria e LGPD**
- Os triggers gravam quem, quando, o quê, os valores antes e depois. Campos criptografados nunca aparecem no resumo da auditoria.
- Exportações de relatórios e de backup também ficam registradas.
- Os dados pessoais limitam-se ao necessário para a operação. O opt-out do WhatsApp é respeitado. O backup completo exige permissões amplas e fica registrado.

---

## 4. Instalação local

Requisitos: Node.js 20 ou superior, Docker (para o Supabase local) e [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
npm install
cp .env.example .env.local        # preencha as variáveis (veja a seção 7)
npm run db:start                  # sobe Postgres, Auth e Storage locais (portas 54321–54324)
npm run db:reset                  # aplica as migrações
npm run dev                       # http://localhost:3000
```

`supabase status` mostra a URL, a `anon key` e a `service_role key` locais para o `.env.local`. Os e-mails de convite e de redefinição de senha ficam no Mailpit (http://localhost:54324).

**Primeiro acesso:**
1. Crie a conta em `/login`, na aba **Criar conta**.
2. O onboarding cria a sua organização, com plano de contas, categorias, departamentos e régua de cobrança padrão.
3. Para conhecer o sistema com dados fictícios, use **Configurações → Dados → Criar ambiente de demonstração**. Isso cria outra organização, marcada como demonstração, que pode ser excluída depois sem afetar os dados reais.

---

## 5. Supabase em produção

1. Crie um projeto no Supabase (região `sa-east-1`, São Paulo, recomendada para a LGPD).
2. Vincule e aplique as migrações:
   ```bash
   npx supabase link --project-ref SEU_PROJETO
   npx supabase db push
   ```
   Os buckets `documents` (privado) e `branding` (público) são criados pela migração `…07`.
3. Em **Authentication → URL Configuration**, defina o *Site URL* com a URL pública. Adicione `https://SEU_DOMINIO/auth/callback` às *Redirect URLs*.
4. Em **Authentication → Email**, configure um SMTP próprio. O SMTP padrão do Supabase tem limite baixo de envio.
5. Copie a `anon key` e a `service_role key` de **Project Settings → API**. A `service_role` vai apenas para variáveis do servidor.

A `service_role` é usada somente no servidor: para convidar usuários, nas rotinas agendadas, no webhook do WhatsApp e para gerar notificações. Todas essas consultas são filtradas pela organização. Sem ela, o sistema continua funcionando, mas convites e rotinas automáticas ficam desativados.

---

## 6. WhatsApp Business (Cloud API oficial da Meta)

1. Em [developers.facebook.com](https://developers.facebook.com), crie um app do tipo *Business* e adicione o produto **WhatsApp**.
2. Cadastre e verifique o número da empresa. Gere um **token permanente** de usuário do sistema, com permissões `whatsapp_business_messaging` e `whatsapp_business_management`.
3. Preencha `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` e `WHATSAPP_APP_SECRET` (em *App Settings → Basic*). Defina também um `WHATSAPP_VERIFY_TOKEN` aleatório.
4. Configure o **webhook**:
   - URL: `https://SEU_DOMINIO/api/whatsapp/webhook`
   - Token de verificação: o mesmo `WHATSAPP_VERIFY_TOKEN`
   - Campo assinado: `messages`

   Toda chamada recebida é validada pela assinatura `X-Hub-Signature-256`.
5. **Modelos de mensagem.** Fora da janela de 24 horas, a Meta só permite mensagens com modelos aprovados.
   - Crie um modelo para cada etapa da régua, na categoria *Utility*.
   - Informe o nome do modelo na etapa, em **Cobranças → Régua**.
   - As variáveis `{{1}}` a `{{4}}` seguem a ordem: nome do cliente, data de vencimento, valor e mês de referência.
6. Em **Cobranças → Régua → Configurações**, mude o modo para **API oficial**. O sistema só permite essa mudança com as variáveis configuradas.
   - Envio sem aprovação humana só é aceito se todas as etapas tiverem um modelo aprovado.
   - Recomendamos manter a aprovação ligada.

Respeite as políticas do WhatsApp Business: envie somente para clientes que forneceram o número, ofereça sempre a opção de parar ("PARAR") e não envie mensagens promocionais pela régua de cobrança.

---

## 7. Variáveis de ambiente

| Variável | Obrigatória | Uso |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | sim | Conexão com o Supabase (protegida pelo RLS) |
| `NEXT_PUBLIC_SITE_URL` | sim | Links de convite e de redefinição de senha |
| `SUPABASE_SERVICE_ROLE_KEY` | recomendada | Convites, rotinas agendadas, webhook e notificações (**somente no servidor**) |
| `APP_ENCRYPTION_KEY` | sim | 32 bytes em base64 para criptografar dados bancários e PIX. Gere com `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. **Não troque depois de usar:** os dados já criptografados ficariam ilegíveis. |
| `CRON_SECRET` | sim em produção | Mínimo de 16 caracteres; protege `/api/cron/*` |
| `ANTHROPIC_API_KEY` | opcional | Assistente IA e sugestões de texto (modelo `claude-opus-5-5`) |
| `WHATSAPP_*` | opcional | Envio pela API oficial (seção 6) |

---

## 8. Deploy (Vercel)

1. Importe o repositório na Vercel. O framework Next.js é detectado sozinho.
2. Cadastre as variáveis da seção 7 em *Production*.
3. O `vercel.json` agenda `/api/cron/daily` uma vez por dia, entre 08:00 e 09:00 (horário de Brasília). A Vercel chama essa rota com `Authorization: Bearer CRON_SECRET`. A rotina gera recorrências, marca vencidos, cria notificações e planeja a régua. Essa frequência funciona no plano Hobby (grátis).
4. Envio automático da régua pela API do WhatsApp: a rota `/api/cron/billing` existe, mas não está agendada, porque o plano Hobby só aceita execução diária. Para agendá-la de hora em hora nos dias úteis, há duas opções:
   - no plano Pro, adicione `{ "path": "/api/cron/billing", "schedule": "30 12-20 * * 1-5" }` ao `vercel.json`;
   - ou use um agendador externo gratuito, como o cron-job.org, chamando `GET https://SEU_DOMINIO/api/cron/billing` com o mesmo cabeçalho `Authorization`.

**Passo a passo completo do deploy gratuito (Vercel + Supabase): [deploy/GUIA-VERCEL.md](deploy/GUIA-VERCEL.md).**

Sem cron configurado, a rotina diária também roda quando um usuário com permissão abre o sistema. A régua pode ser executada manualmente em **Cobranças → Executar régua agora**.

**PWA:** em HTTPS, o navegador oferece "Instalar aplicativo". O service worker guarda apenas arquivos estáticos e nunca dados financeiros. Sem conexão, aparece uma página de aviso.

---

## 9. Testes

```bash
npm test                    # 71 testes unitários
npm run test:integration    # 12 testes com o banco local (exige db:start e db:reset)
npm run typecheck
npm run lint
```

**Testes unitários:**
- dinheiro em centavos, parcelamento sem perda de centavos e datas no fuso de Brasília;
- saldos, métricas, MRR, inadimplência, fluxo de caixa e projeção, DRE e rentabilidade por cliente;
- geração idempotente de recorrências, régua de cobrança (horário comercial, feriados, limites, opt-out, verificação de pagamento) e validação dos textos da IA;
- backup e restauração, CSV no padrão brasileiro (com proteção contra fórmulas) e parsing do webhook.

**Testes de integração**, contra o Postgres real:
- RLS por papel, ausência de exclusão financeira, baixas imutáveis e bloqueio de baixa acima do saldo;
- aprovação obrigatória das mensagens e exclusão restrita a organizações de demonstração;
- backup → restauração com totais idênticos.

Os testes de integração criam e removem os próprios usuários e organizações.

---

## 10. Dependências externas

| Pacote / serviço | Uso |
|---|---|
| Next.js 16, React 19, Tailwind CSS 4 | Aplicação e interface |
| Supabase (`@supabase/supabase-js`, `@supabase/ssr`) | Banco, autenticação, armazenamento |
| zod 4 | Validação de todas as entradas |
| Recharts | Gráficos |
| jsPDF + jspdf-autotable | PDF dos relatórios (gerado no navegador) |
| ExcelJS | Planilhas `.xlsx` (geradas no servidor) |
| `@anthropic-ai/sdk` | Assistente IA (opcional) |
| lucide-react, sonner, next-themes | Ícones, avisos, tema claro/escuro |
| Vitest | Testes |
| Meta WhatsApp Cloud API | Envio de mensagens (opcional) |

---

## 11. Backup e restauração

- **Exportar:** em **Configurações → Dados → Baixar backup**, o sistema gera um JSON completo da organização. A exportação fica registrada na auditoria.
- **Restaurar:** sempre cria uma **organização nova**, nunca sobrescreve a atual.
  - Roda em uma única transação: tudo é gravado ou nada é.
  - Todos os identificadores são gerados de novo.
  - Os vínculos com usuários não são restaurados; convide-os novamente.

Para produção, mantenha também os backups automáticos do Supabase (Point-in-Time Recovery nos planos pagos).

## 12. Limitações conhecidas

- O lint exibe avisos `react-hooks/set-state-in-effect` no padrão de reiniciar formulários ao abrir diálogos. Não são erros; a regra foi rebaixada para aviso, com justificativa em `eslint.config.mjs`.
- Cotações de moeda estrangeira (ferramentas em USD/EUR) são informadas manualmente. Não há consulta automática de câmbio.
- Emissão de nota fiscal e conciliação bancária automática (OFX/Open Finance) não fazem parte desta versão.
