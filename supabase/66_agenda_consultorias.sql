-- HANIF ALVES — AGENDA DE CONSULTORIA (o aluno marca um horário com o instrutor)
-- O que faz:
--  1) consult_settings (uma linha só): liga/desliga, link padrão da videochamada, antecedência mínima para marcar (24 h),
--     prazo para o aluno cancelar (12 h), quantos horários em aberto cada aluno pode ter (1) e quais cursos podem marcar
--     (vazio = todos os alunos com algum curso ativo).
--  2) consult_slots: os horários que o instrutor abre (sem sobreposição).
--  3) consult_bookings: quem marcou qual horário. Um índice único garante que dois alunos nunca fiquem com o mesmo.
--  4) Funções: o aluno vê só os horários livres (consult_student_view); marcar e cancelar passam pelo servidor do site
--     (consult_book / consult_cancel, só a chave de serviço), para o aviso no Telegram e o e-mail nunca serem pulados.
-- Só o administrador lê e escreve as tabelas direto. O link da videochamada só chega ao aluno que marcou.
-- Execute no SQL Editor do Supabase. Pode rodar mais de uma vez.

-- 1) Configuração --------------------------------------------------------------------------------------------------------
create table if not exists public.consult_settings (
  id integer primary key default 1 check (id = 1),
  enabled boolean not null default false,
  meet_url text,
  min_advance_hours integer not null default 24 check (min_advance_hours between 0 and 240),
  cancel_hours integer not null default 12 check (cancel_hours between 0 and 240),
  max_open integer not null default 1 check (max_open between 1 and 10),
  product_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
insert into public.consult_settings (id) values (1) on conflict (id) do nothing;

-- 2) Horários ------------------------------------------------------------------------------------------------------------
create table if not exists public.consult_slots (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null unique,
  duration_minutes integer not null default 30 check (duration_minutes between 15 and 180),
  meet_url text,
  created_at timestamptz not null default now()
);

-- 3) Marcações -----------------------------------------------------------------------------------------------------------
create table if not exists public.consult_bookings (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.consult_slots(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  topic text,
  status text not null default 'booked' check (status in ('booked', 'cancelled')),
  cancelled_by text check (cancelled_by in ('student', 'admin')),
  cancel_reason text,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create unique index if not exists uq_consult_bookings_slot on public.consult_bookings(slot_id) where status = 'booked';
create index if not exists idx_consult_bookings_user on public.consult_bookings(user_id, status);

alter table public.consult_settings enable row level security;
alter table public.consult_slots enable row level security;
alter table public.consult_bookings enable row level security;

drop policy if exists "admin manage consult settings" on public.consult_settings;
create policy "admin manage consult settings" on public.consult_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin manage consult slots" on public.consult_slots;
create policy "admin manage consult slots" on public.consult_slots
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin manage consult bookings" on public.consult_bookings;
create policy "admin manage consult bookings" on public.consult_bookings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.consult_settings, public.consult_slots, public.consult_bookings from anon;
grant all on public.consult_settings, public.consult_slots, public.consult_bookings to authenticated;

-- Horário marcado não pode ser apagado (cancele antes); e um horário não pode passar por cima de outro.
create or replace function public.consult_slot_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.consult_bookings b where b.slot_id = old.id and b.status = 'booked' and old.starts_at > now()) then
      raise exception 'Este horário está marcado por um aluno. Cancele a marcação antes de apagar.';
    end if;
    return old;
  end if;
  if exists (
    select 1 from public.consult_slots s
    where s.id <> new.id
      and s.starts_at < new.starts_at + make_interval(mins => new.duration_minutes)
      and new.starts_at < s.starts_at + make_interval(mins => s.duration_minutes)
  ) then
    raise exception 'Este horário passa por cima de outro que já está na agenda.';
  end if;
  return new;
end;
$$;
drop trigger if exists consult_slots_guard on public.consult_slots;
create trigger consult_slots_guard before insert or update or delete on public.consult_slots
  for each row execute function public.consult_slot_guard();

-- 4) Regras --------------------------------------------------------------------------------------------------------------
create or replace function public.consult_allowed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.account_status = 'active')
    and exists (
      select 1
      from public.user_products up, public.consult_settings s
      where s.id = 1
        and up.user_id = p_user
        and up.access_status = 'active'
        and (cardinality(s.product_ids) = 0 or up.product_id = any (s.product_ids))
    );
$$;
revoke all on function public.consult_allowed(uuid) from public, anon, authenticated;

-- O que o aluno vê: regras, horários livres e as próprias marcações.
create or replace function public.consult_student_view()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  s public.consult_settings;
  v_ok boolean;
  v_slots jsonb := '[]'::jsonb;
  v_mine jsonb;
begin
  if v_uid is null then
    raise exception 'Entre na sua conta.';
  end if;
  select * into s from public.consult_settings where id = 1;
  v_ok := coalesce(s.enabled, false) and public.consult_allowed(v_uid);

  if v_ok then
    select coalesce(jsonb_agg(jsonb_build_object('id', sl.id, 'starts_at', sl.starts_at, 'duration_minutes', sl.duration_minutes) order by sl.starts_at), '[]'::jsonb)
    into v_slots
    from public.consult_slots sl
    where sl.starts_at >= now() + make_interval(hours => s.min_advance_hours)
      and sl.starts_at < now() + interval '60 days'
      and not exists (select 1 from public.consult_bookings b where b.slot_id = sl.id and b.status = 'booked');
  end if;

  select coalesce(jsonb_agg(row_to_json(m)::jsonb order by m.starts_at desc), '[]'::jsonb)
  into v_mine
  from (
    select b.id, sl.starts_at, sl.duration_minutes, b.status, b.topic, b.cancelled_by, b.cancel_reason,
      case when b.status = 'booked' then coalesce(nullif(sl.meet_url, ''), s.meet_url) end as meet_url,
      (b.status = 'booked' and sl.starts_at - now() >= make_interval(hours => s.cancel_hours)) as can_cancel
    from public.consult_bookings b
    join public.consult_slots sl on sl.id = b.slot_id
    where b.user_id = v_uid
    order by sl.starts_at desc
    limit 20
  ) m;

  return jsonb_build_object(
    'enabled', coalesce(s.enabled, false),
    'eligible', public.consult_allowed(v_uid),
    'min_advance_hours', s.min_advance_hours,
    'cancel_hours', s.cancel_hours,
    'max_open', s.max_open,
    'slots', v_slots,
    'mine', v_mine
  );
end;
$$;
revoke all on function public.consult_student_view() from public, anon;
grant execute on function public.consult_student_view() to authenticated;

-- Dados de uma marcação para o aviso (só o servidor usa).
create or replace function public.consult_booking_info(p_booking uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'id', b.id, 'status', b.status, 'cancelled_by', b.cancelled_by, 'cancel_reason', b.cancel_reason, 'topic', b.topic,
    'starts_at', sl.starts_at, 'duration_minutes', sl.duration_minutes,
    'meet_url', coalesce(nullif(sl.meet_url, ''), s.meet_url),
    'name', p.full_name, 'email', p.email, 'phone', p.phone
  )
  from public.consult_bookings b
  join public.consult_slots sl on sl.id = b.slot_id
  join public.profiles p on p.id = b.user_id
  cross join public.consult_settings s
  where b.id = p_booking and s.id = 1;
$$;
revoke all on function public.consult_booking_info(uuid) from public, anon, authenticated;
grant execute on function public.consult_booking_info(uuid) to service_role;

-- Marcar (chamada pelo servidor, depois de conferir a sessão do aluno)
create or replace function public.consult_book(p_user uuid, p_slot uuid, p_topic text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s public.consult_settings;
  v_slot public.consult_slots;
  v_id uuid;
begin
  select * into s from public.consult_settings where id = 1;
  if not coalesce(s.enabled, false) then
    raise exception 'A agenda de consultoria está fechada no momento.';
  end if;
  if not public.consult_allowed(p_user) then
    raise exception 'A consultoria não está liberada para a sua conta.';
  end if;

  -- um pedido por vez por aluno: sem isso, dois cliques simultâneos passariam do limite
  perform pg_advisory_xact_lock(hashtextextended('consult:' || p_user::text, 0));

  select * into v_slot from public.consult_slots where id = p_slot;
  if not found then
    raise exception 'Esse horário não existe mais. Atualize a página.';
  end if;
  if v_slot.starts_at < now() + make_interval(hours => s.min_advance_hours) then
    raise exception 'Marque com pelo menos % horas de antecedência.', s.min_advance_hours;
  end if;
  if (select count(*) from public.consult_bookings b join public.consult_slots sl on sl.id = b.slot_id
      where b.user_id = p_user and b.status = 'booked'
        and sl.starts_at + make_interval(mins => sl.duration_minutes) > now()) >= s.max_open then
    raise exception 'Você já tem o máximo de horários marcados. Cancele um ou espere a conversa acontecer.';
  end if;

  begin
    insert into public.consult_bookings (slot_id, user_id, topic)
    values (p_slot, p_user, nullif(left(btrim(coalesce(p_topic, '')), 500), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Esse horário acabou de ser ocupado. Escolha outro.';
  end;

  return public.consult_booking_info(v_id);
end;
$$;
revoke all on function public.consult_book(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consult_book(uuid, uuid, text) to service_role;

-- Cancelar: o aluno até o prazo; o administrador a qualquer momento.
create or replace function public.consult_cancel(p_user uuid, p_booking uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s public.consult_settings;
  b public.consult_bookings;
  v_starts timestamptz;
  v_admin boolean;
begin
  select * into s from public.consult_settings where id = 1;
  v_admin := exists (select 1 from public.profiles p where p.id = p_user and p.role = 'admin' and p.account_status = 'active');
  select * into b from public.consult_bookings where id = p_booking for update;
  if not found or (not v_admin and b.user_id <> p_user) then
    raise exception 'Marcação não encontrada.';
  end if;
  if b.status <> 'booked' then
    raise exception 'Esta marcação já foi cancelada.';
  end if;
  select starts_at into v_starts from public.consult_slots where id = b.slot_id;
  if not v_admin and v_starts - now() < make_interval(hours => s.cancel_hours) then
    raise exception 'O cancelamento é até % horas antes. Fale com o instrutor.', s.cancel_hours;
  end if;

  update public.consult_bookings set
    status = 'cancelled',
    cancelled_by = case when v_admin and b.user_id <> p_user then 'admin' else 'student' end,
    cancel_reason = nullif(left(btrim(coalesce(p_reason, '')), 300), ''),
    cancelled_at = now()
  where id = p_booking;

  return public.consult_booking_info(p_booking);
end;
$$;
revoke all on function public.consult_cancel(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consult_cancel(uuid, uuid, text) to service_role;

-- Agenda do instrutor: horários a partir de uma data, com quem marcou.
create or replace function public.consult_admin_agenda(p_from timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', sl.id, 'starts_at', sl.starts_at, 'duration_minutes', sl.duration_minutes,
      'booking', (
        select jsonb_build_object('id', b.id, 'topic', b.topic, 'name', p.full_name, 'email', p.email, 'phone', p.phone, 'created_at', b.created_at)
        from public.consult_bookings b join public.profiles p on p.id = b.user_id
        where b.slot_id = sl.id and b.status = 'booked'
      ),
      'cancelled', (select count(*) from public.consult_bookings b where b.slot_id = sl.id and b.status = 'cancelled')
    ) order by sl.starts_at), '[]'::jsonb)
    from public.consult_slots sl
    where sl.starts_at >= p_from
  );
end;
$$;
revoke all on function public.consult_admin_agenda(timestamptz) from public, anon;
grant execute on function public.consult_admin_agenda(timestamptz) to authenticated;

-- Abrir vários horários de uma vez; os que já passaram ou se sobrepõem são pulados.
create or replace function public.consult_add_slots(p_slots jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  item jsonb;
  v_start timestamptz;
  v_minutes integer;
  v_created integer := 0;
  v_skipped integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.';
  end if;
  if jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) > 400 then
    raise exception 'Envie no máximo 400 horários por vez.';
  end if;
  for item in select * from jsonb_array_elements(p_slots) loop
    v_start := (item ->> 'starts_at')::timestamptz;
    v_minutes := (item ->> 'duration_minutes')::integer;
    if v_start <= now() or exists (
      select 1 from public.consult_slots s
      where s.starts_at < v_start + make_interval(mins => v_minutes)
        and v_start < s.starts_at + make_interval(mins => s.duration_minutes)
    ) then
      v_skipped := v_skipped + 1;
    else
      insert into public.consult_slots (starts_at, duration_minutes) values (v_start, v_minutes);
      v_created := v_created + 1;
    end if;
  end loop;
  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end;
$$;
revoke all on function public.consult_add_slots(jsonb) from public, anon;
grant execute on function public.consult_add_slots(jsonb) to authenticated;
