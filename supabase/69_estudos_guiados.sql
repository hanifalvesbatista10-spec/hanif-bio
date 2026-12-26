-- HANIF ALVES — ESTUDOS GUIADOS (depois do SQL 21)
-- O que faz:
--  1) Cria os temas de estudo (PCR, OVACE, trauma de tórax...), escritos pelo administrador no painel.
--     Cada tema nasce como rascunho; só o publicado aparece para o aluno.
--  2) O aluno lê os temas publicados se tiver ALGUM curso com acesso ativo. A trava é do banco.
--     Só o administrador cria, altera e apaga.
-- Execute no SQL Editor do Supabase. Pode rodar mais de uma vez.

-- 1) Tabela --------------------------------------------------------------------------------------------------------------
create table if not exists public.study_topics (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  category text not null default 'Clínico' check (btrim(category) <> ''),
  body text not null default '',
  -- nome do tema no banco de questões (botão "Treinar questões deste tema"); pode ficar vazio
  practice_topic text,
  status text not null default 'draft' check (status in ('draft','published')),
  -- data em que o instrutor revisou o conteúdo (aparece para o aluno)
  reviewed_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_topics_status on public.study_topics(status, category, title);

-- 2) Quem acessa ---------------------------------------------------------------------------------------------------------
-- O usuário logado tem a conta ativa e algum curso com acesso ativo? (usada na regra de leitura do aluno)
create or replace function public.has_active_course()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active')
    and exists (select 1 from public.user_products up where up.user_id = auth.uid() and up.access_status = 'active');
$$;

revoke all on function public.has_active_course() from public, anon;
grant execute on function public.has_active_course() to authenticated;

alter table public.study_topics enable row level security;

drop policy if exists "admin manage study topics" on public.study_topics;
create policy "admin manage study topics" on public.study_topics for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "students read published study topics" on public.study_topics;
create policy "students read published study topics" on public.study_topics for select to authenticated
using (status = 'published' and public.has_active_course());

revoke all on public.study_topics from anon, authenticated;
grant select, insert, update, delete on public.study_topics to authenticated;
