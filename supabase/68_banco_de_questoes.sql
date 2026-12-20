-- HANIF ALVES — BANCO DE QUESTÕES E MODO TREINO (depois do SQL 21)
-- O que faz:
--  1) Cria um banco de questões SEPARADO das provas (só o administrador lê e grava). Cada questão tem tema, gabarito e
--     comentário, e pode ser limitada a alguns cursos. Sem curso marcado, vale para qualquer aluno com algum curso ativo.
--  2) O aluno gera o próprio treino (10, 20 ou 30 questões) por tema. Ele nunca lê o banco direto: o sorteio e a
--     correção são feitos por funções. O gabarito e o comentário de uma questão só saem DEPOIS que ele responde.
--  3) Treino não vale nota nem certificado e não se mistura com as provas. O administrador treina com todas as questões.
-- Execute no SQL Editor do Supabase. Pode rodar mais de uma vez.

-- 1) Tabelas -------------------------------------------------------------------------------------------------------------
create table if not exists public.question_bank (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('choice','multi_choice','true_false','yes_no')),
  title text not null check (btrim(title) <> ''),
  description text,
  image_url text,
  options jsonb not null default '[]'::jsonb,
  correct jsonb not null check (jsonb_typeof(correct) in ('string','array')),
  feedback text,
  feedback_image_url text,
  topic text not null check (btrim(topic) <> ''),
  subtopic text,
  active boolean not null default true,
  -- de qual pergunta de prova a questão foi copiada (impede copiar duas vezes)
  source_block_id uuid unique references public.form_blocks(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.question_bank_products (
  question_id uuid not null references public.question_bank(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  primary key (question_id, product_id)
);

create table if not exists public.practice_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topics text[] not null default '{}',
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.practice_items (
  session_id uuid not null references public.practice_sessions(id) on delete cascade,
  question_id uuid not null references public.question_bank(id) on delete cascade,
  position integer not null,
  answer jsonb,
  is_correct boolean,
  answered_at timestamptz,
  primary key (session_id, question_id)
);

create index if not exists idx_question_bank_active on public.question_bank(active);
create index if not exists idx_question_bank_products_product on public.question_bank_products(product_id);
create index if not exists idx_practice_sessions_user on public.practice_sessions(user_id, created_at desc);
create index if not exists idx_practice_items_question on public.practice_items(question_id);

-- 2) Quem acessa as tabelas ----------------------------------------------------------------------------------------------
alter table public.question_bank enable row level security;
alter table public.question_bank_products enable row level security;
alter table public.practice_sessions enable row level security;
alter table public.practice_items enable row level security;

drop policy if exists "admin manage question bank" on public.question_bank;
create policy "admin manage question bank" on public.question_bank for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin manage question bank products" on public.question_bank_products;
create policy "admin manage question bank products" on public.question_bank_products for all to authenticated
using (public.is_admin()) with check (public.is_admin());

revoke all on public.question_bank, public.question_bank_products from anon;
grant select, insert, update, delete on public.question_bank, public.question_bank_products to authenticated;
-- treinos: ninguém lê direto; só as funções abaixo
revoke all on public.practice_sessions, public.practice_items from anon, authenticated;

-- 3) Regras internas (o navegador não executa) ---------------------------------------------------------------------------
-- O aluno tem direito a esta questão? (curso dela ativo; ou questão sem curso e algum curso ativo)
create or replace function public._practice_has_access(p_question_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.is_admin()
    or exists (
      select 1
      from public.question_bank_products qp
      join public.user_products up on up.product_id = qp.product_id
      where qp.question_id = p_question_id and up.user_id = p_user_id and up.access_status = 'active'
    )
    or (
      not exists (select 1 from public.question_bank_products qp where qp.question_id = p_question_id)
      and exists (select 1 from public.user_products up where up.user_id = p_user_id and up.access_status = 'active')
    );
$$;

-- Um treino com as questões na ordem sorteada. Gabarito e comentário só nas já respondidas. Some a questão que o aluno
-- não pode mais ver e a que foi desativada antes de ser respondida.
create or replace function public._practice_session_json(p_session_id uuid, p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with items as (
    select i.position, i.answer, i.is_correct, (i.answered_at is not null) as answered, q.*
    from public.practice_items i
    join public.question_bank q on q.id = i.question_id
    where i.session_id = p_session_id
      and public._practice_has_access(q.id, p_user_id)
      and (i.answered_at is not null or q.active)
  )
  select jsonb_build_object(
    'session_id', p_session_id,
    'finished', not exists (select 1 from items where not answered),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'question_id', x.id,
        'type', x.type,
        'title', x.title,
        'description', x.description,
        'image_url', x.image_url,
        'options', x.options,
        'topic', x.topic,
        'subtopic', x.subtopic,
        'answered', x.answered,
        'answer', case when x.answered then x.answer end,
        'is_correct', case when x.answered then x.is_correct end,
        'correct', case when x.answered then x.correct end,
        'feedback', case when x.answered then x.feedback end,
        'feedback_image_url', case when x.answered then x.feedback_image_url end
      ) order by x.position)
      from items x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public._practice_has_access(uuid, uuid) from public, anon, authenticated;
revoke all on function public._practice_session_json(uuid, uuid) from public, anon, authenticated;

-- 4) Funções do aluno ----------------------------------------------------------------------------------------------------
-- Temas que ele pode treinar (com a quantidade) e o treino que ficou aberto
create or replace function public.practice_topics()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_topics jsonb;
  v_open jsonb;
  v_session uuid;
  v_json jsonb;
begin
  if v_user is null then
    raise exception 'Entre na sua conta.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'name', t.name, 'total', t.total) order by t.key), '[]'::jsonb)
    into v_topics
  from (
    select public.form_norm(q.topic) as key, mode() within group (order by btrim(q.topic)) as name, count(*) as total
    from public.question_bank q
    where q.active and public._practice_has_access(q.id, v_user)
    group by public.form_norm(q.topic)
  ) t;

  select s.id into v_session
  from public.practice_sessions s
  where s.user_id = v_user and s.finished_at is null
  order by s.created_at desc
  limit 1;

  if v_session is not null then
    v_json := public._practice_session_json(v_session, v_user);
    if not (v_json ->> 'finished')::boolean then
      v_open := jsonb_build_object(
        'session_id', v_session,
        'total', jsonb_array_length(v_json -> 'items'),
        'answered', (select count(*) from jsonb_array_elements(v_json -> 'items') e where (e ->> 'answered')::boolean)
      );
    end if;
  end if;

  return jsonb_build_object('topics', v_topics, 'open', v_open);
end;
$$;

-- Sorteia um treino novo (as que ele ainda não respondeu vêm primeiro) e encerra o que estivesse aberto
create or replace function public.practice_start(p_topics text[], p_quantity integer)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_keys text[];
  v_ids uuid[];
  v_session uuid;
begin
  if v_user is null then
    raise exception 'Entre na sua conta.';
  end if;
  if p_quantity is null or p_quantity not in (10, 20, 30) then
    raise exception 'Escolha 10, 20 ou 30 questões.';
  end if;

  select array_agg(public.form_norm(t)) into v_keys from unnest(p_topics) t;
  if v_keys is null then
    raise exception 'Escolha ao menos um tema.';
  end if;

  select array_agg(d.id) into v_ids
  from (
    select q.id
    from public.question_bank q
    where q.active
      and public.form_norm(q.topic) = any (v_keys)
      and public._practice_has_access(q.id, v_user)
    order by
      exists (
        select 1 from public.practice_items i
        join public.practice_sessions s on s.id = i.session_id
        where s.user_id = v_user and i.question_id = q.id and i.answered_at is not null
      ),
      random()
    limit p_quantity
  ) d;

  if v_ids is null then
    raise exception 'Não há questões disponíveis para os temas escolhidos.';
  end if;

  update public.practice_sessions set finished_at = now() where user_id = v_user and finished_at is null;

  insert into public.practice_sessions (user_id, topics) values (v_user, v_keys) returning id into v_session;

  insert into public.practice_items (session_id, question_id, position)
  select v_session, x.id, x.position
  from (select u.id, row_number() over (order by random())::integer as position from unnest(v_ids) u(id)) x;

  return public._practice_session_json(v_session, v_user);
end;
$$;

create or replace function public.practice_get(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not exists (select 1 from public.practice_sessions where id = p_session_id and user_id = auth.uid()) then
    raise exception 'Treino não encontrado.';
  end if;
  return public._practice_session_json(p_session_id, auth.uid());
end;
$$;

-- Corrige uma resposta. Cada questão é respondida uma vez: repetir a chamada devolve o resultado já gravado.
create or replace function public.practice_answer(p_session_id uuid, p_question_id uuid, p_answer jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_item public.practice_items;
  v_question public.question_bank;
  v_correct boolean;
  v_json jsonb;
begin
  if not exists (select 1 from public.practice_sessions where id = p_session_id and user_id = v_user) then
    raise exception 'Treino não encontrado.';
  end if;

  select * into v_item from public.practice_items
  where session_id = p_session_id and question_id = p_question_id
  for update;
  if not found or not public._practice_has_access(p_question_id, v_user) then
    raise exception 'Questão não disponível neste treino.';
  end if;

  if v_item.answered_at is null then
    select * into v_question from public.question_bank where id = p_question_id;
    if not v_question.active then
      raise exception 'Questão não disponível neste treino.';
    end if;
    if p_answer is null
      or jsonb_typeof(p_answer) not in ('string', 'array')
      or (jsonb_typeof(p_answer) = 'string' and btrim(p_answer #>> '{}') = '')
      or (jsonb_typeof(p_answer) = 'array' and jsonb_array_length(p_answer) = 0) then
      raise exception 'Escolha uma resposta.';
    end if;

    select g.o_correct into v_correct
    from public._form_grade_one(v_question.type, 1, v_question.correct, null, false, false, p_answer) g;

    update public.practice_items
    set answer = p_answer, is_correct = coalesce(v_correct, false), answered_at = now()
    where session_id = p_session_id and question_id = p_question_id;
  end if;

  v_json := public._practice_session_json(p_session_id, v_user);
  if (v_json ->> 'finished')::boolean then
    update public.practice_sessions set finished_at = coalesce(finished_at, now()) where id = p_session_id;
  end if;
  return v_json;
end;
$$;

revoke all on function public.practice_topics() from public, anon;
revoke all on function public.practice_start(text[], integer) from public, anon;
revoke all on function public.practice_get(uuid) from public, anon;
revoke all on function public.practice_answer(uuid, uuid, jsonb) from public, anon;
grant execute on function public.practice_topics() to authenticated;
grant execute on function public.practice_start(text[], integer) to authenticated;
grant execute on function public.practice_get(uuid) to authenticated;
grant execute on function public.practice_answer(uuid, uuid, jsonb) to authenticated;

-- 5) Gravação pelo painel: tudo numa transação (questão e cursos juntos, ou nada) ------------------------------------------
-- security invoker: valem as regras de acesso das tabelas (só administrador).
create or replace function public.question_bank_add(p_rows jsonb, p_product_ids uuid[])
returns integer
language plpgsql
security invoker
set search_path to 'public'
as $$
declare
  v_ids uuid[];
begin
  if not public.is_admin() then
    raise exception 'Só o administrador grava no banco de questões.';
  end if;

  with added as (
    insert into public.question_bank
      (type, title, description, image_url, options, correct, feedback, feedback_image_url, topic, subtopic, source_block_id)
    select r.type, r.title, r.description, r.image_url, r.options, r.correct, r.feedback, r.feedback_image_url,
           r.topic, r.subtopic, r.source_block_id
    from jsonb_to_recordset(p_rows) as r(type text, title text, description text, image_url text, options jsonb,
      correct jsonb, feedback text, feedback_image_url text, topic text, subtopic text, source_block_id uuid)
    -- a mesma pergunta de prova não entra duas vezes
    on conflict (source_block_id) do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from added;

  insert into public.question_bank_products (question_id, product_id)
  select q, p from unnest(v_ids) q cross join unnest(coalesce(p_product_ids, '{}')) p
  on conflict do nothing;

  return coalesce(array_length(v_ids, 1), 0);
end;
$$;

create or replace function public.question_bank_update(p_id uuid, p_row jsonb, p_product_ids uuid[])
returns void
language plpgsql
security invoker
set search_path to 'public'
as $$
begin
  if not public.is_admin() then
    raise exception 'Só o administrador grava no banco de questões.';
  end if;

  update public.question_bank q set
    type = r.type, title = r.title, description = r.description, image_url = r.image_url, options = r.options,
    correct = r.correct, feedback = r.feedback, feedback_image_url = r.feedback_image_url, topic = r.topic,
    subtopic = r.subtopic, updated_at = now()
  from jsonb_to_record(p_row) as r(type text, title text, description text, image_url text, options jsonb,
    correct jsonb, feedback text, feedback_image_url text, topic text, subtopic text)
  where q.id = p_id;
  if not found then
    raise exception 'Questão não encontrada.';
  end if;

  delete from public.question_bank_products where question_id = p_id;
  insert into public.question_bank_products (question_id, product_id)
  select p_id, p from unnest(coalesce(p_product_ids, '{}')) p
  on conflict do nothing;
end;
$$;

revoke all on function public.question_bank_add(jsonb, uuid[]) from public, anon;
revoke all on function public.question_bank_update(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.question_bank_add(jsonb, uuid[]) to authenticated;
grant execute on function public.question_bank_update(uuid, jsonb, uuid[]) to authenticated;

-- 6) Apagar um curso não pode liberar as questões dele para todos ---------------------------------------------------------
-- A questão que só pertencia ao curso apagado perde o vínculo; sem curso ela valeria para qualquer aluno. Então é desativada.
create or replace function public._practice_on_product_delete()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.question_bank q set active = false, updated_at = now()
  where exists (select 1 from public.question_bank_products p where p.question_id = q.id and p.product_id = old.id)
    and not exists (select 1 from public.question_bank_products p where p.question_id = q.id and p.product_id <> old.id);
  return old;
end;
$$;
revoke all on function public._practice_on_product_delete() from public, anon, authenticated;

drop trigger if exists practice_on_product_delete on public.products;
create trigger practice_on_product_delete before delete on public.products
for each row execute function public._practice_on_product_delete();
