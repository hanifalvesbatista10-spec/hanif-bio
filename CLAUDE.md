# hanif-bio — contexto do projeto

Plataforma de Hanif Alves (instrutor de APH, urgência e emergência): site público, vendas, área de membros e painel administrativo. Público: profissionais e estudantes de APH. Detalhes de produto e posicionamento em `PRODUCT.md`. A interface e a comunicação com o dono são em **português do Brasil**.

> `README.md` está desatualizado (cita Kiwify). A fonte de verdade é o código, `PRODUCT.md`, `docs/` e `SECURITY_AUDIT.md`.

## Stack

- **Frontend:** React 18 + Vite 6 + React Router 7 (SPA), JavaScript (`.jsx`), CSS puro com tokens em `src/styles/tokens.css`. Sem TypeScript, Tailwind ou shadcn.
- **Backend:** funções serverless na Vercel em `api/` (ajudantes em `api/_lib/`). Plano grátis (Hobby).
- **Banco:** Supabase (Postgres + RLS + Auth + Storage). Projeto `hanif-alves-plataforma` (ref `qgenfhyzobauknptwsex`).
- **Integrações:** Mux (vídeo das aulas), Cloudflare R2 (arquivos para download), InfinitePay (Pix/cartão), Asaas (boleto), Resend (e-mail), Telegram (avisos ao dono), Daily.co (encontros ao vivo), Meta (Pixel + API de Conversões, só com aceite dos cookies de anúncios), Gemini ou Anthropic (IA do Radar de Evidências).
- **Hospedagem:** Vercel, projeto `hanif-bio`, domínio `www.aphhardcore.com`. Deploy automático a cada push na `main`.

## Comandos

```bash
npm install
npm run dev      # Vite em http://localhost:5173 (configuração em .claude/launch.json: "hanif-bio-dev")
npm run build    # confere se compila
npm run preview
```

Não há suíte de testes nem lint configurados: a verificação é `npm run build` mais teste no navegador. Em `npm run dev` as rotas `/api/*` **não existem** (só no site publicado); o ambiente local usa o mesmo banco Supabase da produção, então escritas locais são reais.

## Estrutura

```
src/pages/{public,student,admin,auth}   páginas por área
src/components/{admin,member,layout,sections,ui,...}
src/services/                           acesso a dados e clientes das APIs (supabase.js, mux.js, r2.js, radar.js...)
src/styles/                             tokens.css e CSS por área
src/App.jsx                             todas as rotas (admin em /admin/*, aluno em /minha-area/*)
api/                                    funções serverless; api/_lib/ = código compartilhado
supabase/NN_*.sql                       migrations numeradas, rodadas manualmente (última: 70)
docs/                                   guias de operação (checkout, mux, afiliados, provas...)
```

## Convenções

- **Migrations:** arquivo novo `supabase/NN_descricao.sql`, incremental, idempotente (`if not exists`, `drop policy if exists`), com cabeçalho em português explicando o que faz. Nunca editar migration antiga.
- **RLS e autorização:** administrador é checado por `public.is_admin()`. Automação com chave de serviço não aprova nem publica conteúdo (regra no banco). Segredos só no servidor; só `VITE_*` chegam ao navegador.
- **Limite de 12 funções na Vercel Hobby (hoje 12):** nova rota deve entrar como ação de uma função existente (padrão em `api/r2-sign.js`, `api/mux-asset.js` e `api/cron-recover-sales.js?job=...`) ou juntar funções. Há no máximo 2 crons (diário de recuperação de vendas e semanal do Radar). Só a função do cron (`api/cron-recover-sales.js`) tem `maxDuration` de 60 s configurado em `vercel.json`; as demais usam o padrão da Vercel.
- **E-mails ao comprador (SQL 54):** `api/_lib/buyerEmails.js`. A confirmação de compra sai de `markOrderPaid` (uma vez por pedido, trava em `orders.buyer_email_sent_at`; falha grava `buyer_email_error` e avisa o dono no Telegram, sem derrubar o pagamento). O lembrete de cadastro (pedido pago sem conta: 2 dias e depois +4 dias, `access_reminder_stage`) roda no cron diário, antes da checagem de `recovery_settings.enabled`. A conta precisa ter o MESMO e-mail da compra.
- **Módulos, conclusão e aula em PDF (SQL 55):** `product_modules` (módulo é do curso; a aula fica em `product_lesson_links.module_id`), `lesson_progress` (aluno marca a própria aula: manual ou automática no fim do vídeo; base da presença do certificado) e `product_lessons.content_type` (`video` ou `pdf`; o PDF da aula reaproveita `attachment_file_*` no R2 e abre inline via `r2-sign` com `inline: true`). Telas: `CoursePlaylist.jsx` e `LessonPlayers.jsx` (aluno), `LessonsPage.jsx` (painel). Sem a migration, as telas caem no modo antigo.
- **Presença para o certificado (SQL 56):** o certificado continua emitido à mão. `meeting_attendance` + função `mark_meeting_attendance` (aluno só marca por ela, do início do encontro até 1 h depois do fim); aula ao vivo usa `lesson_progress.source = 'live'` (trigger só aceita com a aula ao vivo); o painel grava com `admin`. Painel: `/admin/presenca` (`AttendancePage.jsx`, exporta CSV) e colunas de presença em `IssuePanel.jsx`. Contas em `src/services/attendance.js`.
- **Encontro com Meet (SQL 57):** `live_meetings.meet_url` (link externo; o aluno entra em nova aba em vez da sala do Daily) e `ended_at` (encerrar agora; +30 min aumenta `duration_minutes`). "Ao vivo" = de 30 min antes até o fim da duração (`meetingLive` em `services/meeting.js`); não há detecção real do fim pelo Google (exigiria Workspace Events API). Em `LessonsPage.jsx` a organização em lote (caixinhas + barra, seletor na linha, arrastar e soltar) grava tudo por `commitLayout` (renumera 1..n e ajusta `module_id`).
- **Envio de vídeo em segundo plano:** `src/services/uploadQueue.js` (fila fora das telas, um envio por vez, sobrevive à navegação no painel, mas não a recarregar/fechar a aba) e `components/admin/UploadTray.jsx` (quadro no `AdminLayout`). Aula nova é gravada antes do envio como rascunho com `mux_status = 'uploading'` e só publica quando o arquivo chega; troca de vídeo mantém o antigo no ar e só atualiza a aula no fim. O endereço de envio do Mux vale 24 h (`api/mux-asset.js`).
- **Lista de usuários (SQL 58):** nunca baixar todos os `profiles` (o PostgREST corta em 1000 linhas sem avisar). `admin_list_users(...)` (só `is_admin()`) faz busca sem acento, filtros, ordenação e página no banco e devolve `course_count` e `total_count`; `admin_users_summary()` dá os contadores. Usadas em `UsersPage.jsx` (filtros na URL, exporta CSV em blocos de 500) e `AccessPage.jsx` (busca + "Mostrar mais"). Para listas grandes em outras telas, usar `fetchAllRows` de `src/services/paging.js` (com `.order()` estável) ou uma função assim.
- **Aluno lê o próprio produto (SQL 59):** a policy pública de `products` só mostra produtos `active`; a `students read own products` deixa o aluno com acesso ativo ler o produto em qualquer status (ex.: `unlisted`). Sem ela, o curso some de "Meus cursos" e as aulas ficam invisíveis (a policy das aulas lê `products` por causa da garantia). Ao criar policies que dependem de `products`, lembrar que o aluno só enxerga o que essa regra permite.
- **Grupo de WhatsApp do curso (SQL 60):** o link fica em `product_group_links` (um por curso), NUNCA em `products`, que é pública. Admin grava no editor do curso (`ProductEditorPageV4.jsx`, `services/groupLinks.js`); aluno só lê o dos cursos com acesso ativo (RLS). Sai em `api/checkout-status.js` (`groupLinks`, só com pedido pago), no e-mail de confirmação (`buyerEmails.js`) e na área do aluno (`GroupInvite.jsx`, card do curso). Sem a migration, tudo segue sem o grupo.
- **Modo prova (SQL 62):** em `forms.settings`: `exam_mode`, `exam_max_exits` (padrão 3) e `one_per_email` (só prova pública do administrador; a do parceiro ignora). `useExamGuard.js` (usado por `FormRunner.jsx`) conta saídas da tela (aba, app, foco; menos de 2 s não conta; recarregar conta como saída; encerra e envia no limite) e guarda em `form_submissions.exam_log` (público: vai em `p_respondent.exam` para `submit_public_form`; aluno: `form_log_exam`). O navegador não permite impedir a saída, só detectar; ferramentas de leitura de tela (Lens, Circle to Search) podem não contar. Prova pública com tempo ou modo prova abre uma tela de início (`PublicFormPage.jsx`) que guarda o início no aparelho; o banco recusa envio mais de 10 min depois do limite (2 a 10 min = marcado como atrasado). Embaralhar alternativas e perguntas agora vale também para prova pública.
- **Resultado da prova pública (SQL 63):** `form_submissions.result_token` (uuid secreto por resposta). `submit_public_form` devolve o código (null em prova de parceiro); a tela final de `PublicFormPage.jsx` mostra o link `/f/:slug/resultado/:token` (e o aparelho guarda em `fx-pub-result-<form>` para avisar "você já enviou"); `PublicResultPage.jsx` chama `public_form_get_result(token)` (anon) e reaproveita `ResultReview`, com as regras de liberação das provas de aluno (imediata libera sozinha no envio; manual/data esperam). Gabarito só com `show_key`. Provas de PARCEIRO ficam de fora de propósito (pré e pós usam as mesmas perguntas). O painel (`FormResultsPage.jsx`) tem "Copiar link do resultado" para quem perdeu o link. Sem a migration, nada disso aparece.
- **Prova só para certos cursos (SQL 64):** `form_products` (prova x curso; só o administrador lê e grava). Sem linha = todos os alunos; com linhas = só quem tem acesso ATIVO a pelo menos um dos cursos. A regra fica em `form_student_allowed(prova, aluno)` e é usada por `form_list_for_student` (some da aba Atividades; quem já respondeu continua vendo o resultado e não começa nova tentativa), `form_start_attempt` (recusa também pelo link direto; as perguntas só são lidas com tentativa em andamento) e `form_duplicate` (copia os cursos). `forms.product_id` (curso único antigo) continua valendo junto e é copiado para a tabela nova; o editor novo grava só em `form_products` (e zera `product_id`). Só vale para prova de ALUNOS (a pública, por link, não tem login; a de parceiro ignora). Editor em `FormBuilderPage.jsx` ("Para quem"), `fetchFormProducts`/`formOpenForStudent` em `services/forms.js` (usados também em `FormsPage.jsx` e `StudentPerformancePage.jsx`). Sem a migration, o editor cai no modo de um curso só.
- **Volante de 6 números:** formulário público com `settings.layout = "numbers"` troca as perguntas por nome + 6 números de 1 a 60 (`components/forms/NumberPicker.jsx`); o jogo é gravado como texto na primeira pergunta. Encerra por `forms.ends_at`.
- **Verificação "não sou um robô" (Cloudflare Turnstile):** `src/services/captcha.js` (`getCaptchaToken()`, janelinha própria criada em JS; estilo em `styles/captcha.css`). Toda chamada do Supabase Auth que o CAPTCHA do Supabase exige leva `captchaToken` pedido na hora (comprovante vale uma vez): login do aluno e do painel, cadastro, "Esqueci minha senha", reenviar confirmação (login, cadastro e `UsersPage.jsx`), link de nova senha em `UsersPage.jsx` e a conferência da senha atual em `SecurityCard.jsx`. **Nova chamada de `supabase.auth.signInWithPassword/signUp/resend/resetPasswordForEmail/signInWithOtp` precisa do mesmo padrão, senão quebra quando o CAPTCHA estiver ligado.** Sem `VITE_TURNSTILE_SITE_KEY` (pública) nada aparece e tudo funciona como antes. A Secret Key fica só no Supabase (Authentication > Attack Protection), nunca no repositório nem na Vercel. Ordem de ligar: variável + Redeploy, e só depois o CAPTCHA no Supabase. Teste local: site key de teste da Cloudflare `1x00000000000000000000AA`.
- **Abertura cinematográfica da home (SQL 65):** `src/components/cinematic/` (`CinematicHero.jsx`, `useScrollScene.js`, `config.js`, `cinematic.css`), carregada sob demanda por `ConversionHomePage.jsx`. Cena fixa (`sticky`) com 4 momentos guiados pela rolagem; sem biblioteca de animação; só `transform`/`opacity`; movimento reduzido vira blocos em sequência. Textos, botões e imagens vêm de `site_settings.cinematic` (jsonb, editável em Configurações do site; vazio = padrão do código; `enabled: false` volta à abertura simples antiga `Hero.jsx`). Destino da mentoria vem do cadastro (`services/mentorship.js`), não de endereço fixo. Detalhes, briefing de mídia e validação em `docs/landing-cinematica.md`.
- **Agenda de consultoria (SQL 66):** `consult_settings` (uma linha: ligada, link da videochamada, antecedência 24 h, cancelamento 12 h, horários em aberto por aluno, cursos que podem marcar), `consult_slots` e `consult_bookings` (índice único impede dois alunos no mesmo horário). Só o administrador acessa as tabelas; o aluno lê por `consult_student_view()`. **Marcar e cancelar passam por `/api/meeting` (ações `consult-book`/`consult-cancel`, `api/_lib/consult.js`)**, que chama `consult_book`/`consult_cancel` com a chave de serviço e avisa o dono no Telegram e o aluno por e-mail (as funções não são executáveis pelo navegador). Telas: `StudentConsultationPage.jsx` (`/minha-area/consultoria`) e `ConsultationsPage.jsx` (`/admin/consultorias`). Horários sempre em Brasília (`services/consult.js`). As duas telas usam o calendário do mês (`components/consult/MonthCalendar.jsx`) com três períodos (manhã até 11:59, tarde até 17:59, noite), o dono marca o período em que estará disponível ("Estou disponível") e todos os horários da faixa dele são abertos para os alunos (`periodTimes`, faixas ajustáveis em "Meus períodos"); dá para fechar ou abrir horários um a um. As faixas ficam no `localStorage` do painel (`consult-faixas`), não no banco. **SQL 67:** o aluno toca no horário e escolhe **1 hora (consulta)** ou **30 minutos (tira-dúvidas)**, no máximo 1 de cada por semana (segunda a domingo); o painel abre horários de 1 hora (padrão) ou de 30 min, e a consulta cabe num de 1 hora ou em dois de 30 seguidos (`consult_window_free`); a marcação guarda `kind`, `starts_at` e `ends_at` e uma exclusão no banco impede sobreposição. `max_open` ficou sem uso.
- **Banco de questões e treino (SQL 68):** `question_bank` + `question_bank_products` (só `is_admin()`; separado das provas; tipos `choice`, `multi_choice`, `true_false`, `yes_no`; tema obrigatório; sem curso = qualquer aluno com algum curso ativo). O aluno NUNCA lê o banco: `practice_topics/start/get/answer` sorteiam sem gabarito e corrigem uma resposta por vez (`_form_grade_one`); gabarito e comentário só depois de responder. Telas: `QuestionBankPage.jsx` (`/admin/banco-de-questoes`, criar, importar e copiar de prova; `components/admin/bank/`) e `StudentPracticePage.jsx` (`/minha-area/treino`, fora de `/atividades/` para não esconder uma prova de endereço "treino"). `QuestionEditor` com `variant="bank"`; conversão linha↔editor em `services/formBlocks.js`, regras do banco em `services/bankModel.js`. Treino não vale nota e não entra em "Meu desempenho". O painel grava por `question_bank_add/update` (uma transação); apagar um curso desativa as questões que eram só dele (trigger em `products`).
- **Estudos Guiados (SQL 69):** `study_topics` (título, categoria, texto, `practice_topic`, `status` rascunho/publicado, `reviewed_on`). Só `is_admin()` grava; o aluno com ALGUM curso ativo lê os publicados (`has_active_course()`, RLS). O texto é um campo só com marcação simples (`## parte` entra no índice; listas, negrito, tabela, `>`), lido por `services/studyText.js` e desenhado por `components/study/StudyText.jsx` sem HTML. Imagem numa linha só: `![legenda](/estudos/tema/arquivo.svg)` (só caminho do próprio site ou https); os desenhos ficam em `public/estudos/`, então precisam estar publicados antes de o texto que os usa. Telas: `StudentStudyPage.jsx` (`/minha-area/estudos`, botão para `/minha-area/treino?tema=`) e `StudyTopicsPage.jsx`/`StudyTopicEditorPage.jsx` (`/admin/estudos-guiados`). Conteúdo clínico é revisado pelo dono antes de publicar; base de conduta é o protocolo SAMU 192 SAV 2026 (licença CC BY-NC-SA: texto próprio com fonte, sem copiar figuras). O menu do aluno (topo e celular) leva cinco itens: Configurações fica no menu da foto.
- **Slides do módulo (SQL 70):** link da Canva por módulo em `module_slides` (tabela própria: o aluno só lê depois da garantia de 7 dias, mesma trava das aulas; admin grava em `LessonsPage.jsx`, janela do módulo). `services/slidesLink.js` aceita link de Incorporar/visualização ou o código HTML e RECUSA link de edição (o banco repete a regra). Aluno: item "Slides do módulo" no menu do curso e botão na aula (`ModuleSlides.jsx`, "Ampliar" é só CSS). O embed da Canva é público para quem tiver o link. Sem a migration, nada disso aparece.
- **Variáveis de ambiente:** mudança só vale após novo deploy (Redeploy). Nunca imprimir nem commitar valores.
- **Parceiros (SQL 52):** uma pessoa de confiança com acesso SÓ a provas (pré e pós-testes), em `/parceiro`. Quem é parceiro é quem tem linha ativa em `public.partners` (não mexe em `profiles.role`). O isolamento é do banco: policies `partner ...` nas tabelas de provas, `can_manage_form()` nas funções `form_*` e gatilhos que forçam prova pública, sem produto, com limites, ritmo máximo e teto de respostas (SQL 53 reforça; o SQL 61 tirou a regra de um envio por e-mail: o mesmo e-mail pode responder a prova de novo, ex.: pré e pós pelo mesmo link). Em `form_submissions` a API só grava `instructor_feedback`. As telas de provas do admin são reaproveitadas pelo gancho `useFormsArea()`. Ao mexer em `forms*`, `form_*` ou RLS, conferir que o parceiro continua sem ver nada além das provas dele.
- **Admin:** novas telas entram em `src/App.jsx` (rota) e `src/components/admin/adminNav.js` (menu). As telas de edição voltam para a lista depois de salvar.
- **Design:** usar os tokens (`--brand-navy`, `--brand-red`, `--font-display`). Skill `impeccable` manda no visual; `PRODUCT.md` é o contexto de marca.

## Regras de trabalho com o dono

- **Commit e push só quando o dono escrever "Faça o commit e o push".** Nada de deploy, merge ou PR por conta própria.
- Testar de verdade antes de reportar (build e navegador; produção só com dados fictícios e limpando depois). Relatar de forma direta, em português.
- SQL em produção (via SQL Editor ou conector do Supabase) só depois de mostrar o que vai rodar; nada destrutivo sem confirmação.
- Avisar quando for preciso Redeploy, variável nova ou SQL manual.

## Equipe de agentes (`.claude/agents/`)

O agente principal escolhe os especialistas pelo tipo de tarefa. Tarefa pequena vai direto a um especialista (ou é feita sem delegar).

| Agente | Quando |
|---|---|
| `orchestrator` | tarefas multi-área, ambíguas ou grandes; planeja, delega e valida |
| `ui-ux` | design, layout, responsividade, acessibilidade, landing pages |
| `frontend` | implementação React, formulários, integração com APIs/Supabase |
| `supabase` | tabelas, migrations, RLS, Auth, Storage (escreve SQL, não executa) |
| `content-copy` | textos de interface, CTAs, páginas de venda |
| `security` | auditoria de autenticação, autorização, RLS, endpoints, segredos |
| `qa` | teste real de fluxos, regressões, desktop e celular |
| `code-review` | revisão final do diff |

Os agentes `impeccable-*` pertencem ao fluxo da Skill `impeccable`; não chamar diretamente.

## Skills (nomes reais)

- `superpowers:*` (plugin 6.3.0): método (brainstorming, writing-plans, systematic-debugging, verification-before-completion, requesting/receiving-code-review...).
- `impeccable` (projeto + plugin 4.2.0): design e interface.
- `humanizer` (plugin 2.11.2): naturalizar textos; padrões escritos para inglês.
- `landing-page`: existe só no nível da conta Claude, não como Skill local.
- `owasp-security` e `VibeSec-Skill`: em `.agents/skills/` (o Claude Code não as carrega sozinho; ler `SKILL.md` pelo caminho).
