-- HANIF ALVES — CONSULTORIA COM DOIS TIPOS DE ATENDIMENTO (depois do SQL 66)
-- O que faz:
--  1) O aluno escolhe entre CONSULTA (1 hora) e TIRA-DÚVIDAS (30 minutos). As durações são fixas.
--  2) Limite: no máximo 1 consulta e 1 tira-dúvidas por semana (segunda a domingo, horário de Brasília). Marcação
--     cancelada não conta. Substitui o "horários em aberto por aluno" do SQL 66 (a coluna max_open fica sem uso).
--  3) Os horários que o instrutor abre continuam em blocos de 30 minutos; a consulta usa dois blocos seguidos.
--     O banco não deixa duas marcações passarem uma por cima da outra, nem apagar um bloco que está marcado.
-- Execute no SQL Editor do Supabase. Pode rodar mais de uma vez.

-- 1) Marcação passa a guardar o tipo e o intervalo que ocupa -------------------------------------------------------------
alter table public.consult_bookings add column if not exists kind text not null default 'duvida';
alter table public.consult_bookings add column if not exists starts_at timestamptz;
alter table public.consult_bookings add column if not exists ends_at timestamptz;

update public.consult_bookings b set
  starts_at = sl.starts_at,
  ends_at = sl.starts_at + make_interval(mins => sl.duration_minutes),
  kind = case when sl.duration_minutes >= 60 then 'consulta' else 'duvida' end
from public.consult_slots sl
where sl.id = b.slot_id and b.starts_at is null;

alter table public.consult_bookings alter column starts_at set not null;
alter table public.consult_bookings alter column ends_at set not null;
alter table public.consult_bookings drop constraint if exists consult_bookings_kind_check;
alter table public.consult_bookings add constraint consult_bookings_kind_check check (kind in ('consulta', 'duvida'));
alter table public.consult_bookings drop constraint if exists consult_bookings_no_overlap;
alter table public.consult_bookings add constraint consult_bookings_no_overlap
  exclude using gist (tstzrange(starts_at, ends_at) with &&) where (status = 'booked');

-- 2) Ajudantes (só uso interno) ------------------------------------------------------------------------------------------
create or replace function public.consult_minutes(p_kind text)
returns integer
language sql
immutable
as $$ select case p_kind when 'consulta' then 60 else 30 end $$;

-- Semana (a segunda-feira dela) de um horário, em Brasília.
create or replace function public.consult_week(p_at timestamptz)
returns date
language sql
stable
as $$ select date_trunc('week', p_at at time zone 'America/Sao_Paulo')::date $$;

-- Há blocos abertos em sequência a partir de p_start, cobrindo p_minutes, sem marcação no caminho?
create or replace function public.consult_window_free(p_start timestamptz, p_minutes integer)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_at timestamptz := p_start;
  v_end timestamptz := p_start + make_interval(mins => p_minutes);
begin
  while v_at < v_end loop
    select sl.starts_at + make_interval(mins => sl.duration_minutes) into v_at
    from public.consult_slots sl where sl.starts_at = v_at;
    if not found then
      return false;
    end if;
  end loop;
  return not exists (
    select 1 from public.consult_bookings b
    where b.status = 'booked' and b.starts_at < v_end and p_start < b.ends_at
  );
end;
$$;
revoke all on function public.consult_window_free(timestamptz, integer) from public, anon, authenticated;

-- Bloco que faz parte de uma marcação futura não pode ser apagado (vale para o 1º e o 2º bloco da consulta).
create or replace function public.consult_slot_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'DELETE' then
    if exists (
      select 1 from public.consult_bookings b
      where b.status = 'booked' and b.ends_at > now()
        and b.starts_at < old.starts_at + make_interval(mins => old.duration_minutes)
        and old.starts_at < b.ends_at
    ) then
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

-- 3) O que o aluno vê: para cada horário livre, o que cabe nele ----------------------------------------------------------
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
    select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'starts_at', f.starts_at, 'duration_minutes', f.duration_minutes,
      'duvida', f.duvida, 'consulta', f.consulta) order by f.starts_at), '[]'::jsonb)
    into v_slots
    from (
      select sl.id, sl.starts_at, sl.duration_minutes,
        public.consult_window_free(sl.starts_at, public.consult_minutes('duvida')) as duvida,
        public.consult_window_free(sl.starts_at, public.consult_minutes('consulta')) as consulta
      from public.consult_slots sl
      where sl.starts_at >= now() + make_interval(hours => s.min_advance_hours)
        and sl.starts_at < now() + interval '60 days'
    ) f
    where f.duvida or f.consulta;
  end if;

  select coalesce(jsonb_agg(row_to_json(m)::jsonb order by m.starts_at desc), '[]'::jsonb)
  into v_mine
  from (
    select b.id, b.kind, b.starts_at, (extract(epoch from b.ends_at - b.starts_at) / 60)::integer as duration_minutes,
      b.status, b.topic, b.cancelled_by, b.cancel_reason,
      case when b.status = 'booked' then coalesce(nullif(sl.meet_url, ''), s.meet_url) end as meet_url,
      (b.status = 'booked' and b.starts_at - now() >= make_interval(hours => s.cancel_hours)) as can_cancel
    from public.consult_bookings b
    join public.consult_slots sl on sl.id = b.slot_id
    where b.user_id = v_uid
    order by b.starts_at desc
    limit 40
  ) m;

  return jsonb_build_object(
    'enabled', coalesce(s.enabled, false),
    'eligible', public.consult_allowed(v_uid),
    'min_advance_hours', s.min_advance_hours,
    'cancel_hours', s.cancel_hours,
    'slots', v_slots,
    'mine', v_mine
  );
end;
$$;
revoke all on function public.consult_student_view() from public, anon;
grant execute on function public.consult_student_view() to authenticated;

create or replace function public.consult_booking_info(p_booking uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'id', b.id, 'kind', b.kind, 'status', b.status, 'cancelled_by', b.cancelled_by, 'cancel_reason', b.cancel_reason, 'topic', b.topic,
    'starts_at', b.starts_at, 'duration_minutes', (extract(epoch from b.ends_at - b.starts_at) / 60)::integer,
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

-- 4) Marcar e cancelar (só o servidor) -----------------------------------------------------------------------------------
-- A versão antiga (sem o tipo) sai; quem chamar sem p_kind marca um tira-dúvidas.
drop function if exists public.consult_book(uuid, uuid, text);
create or replace function public.consult_book(p_user uuid, p_slot uuid, p_topic text, p_kind text default 'duvida')
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s public.consult_settings;
  v_slot public.consult_slots;
  v_minutes integer;
  v_id uuid;
begin
  select * into s from public.consult_settings where id = 1;
  if not coalesce(s.enabled, false) then
    raise exception 'A agenda de consultoria está fechada no momento.';
  end if;
  if not public.consult_allowed(p_user) then
    raise exception 'A consultoria não está liberada para a sua conta.';
  end if;
  if p_kind is null or p_kind not in ('consulta', 'duvida') then
    raise exception 'Escolha entre consulta e tira-dúvidas.';
  end if;
  v_minutes := public.consult_minutes(p_kind);

  -- um pedido por vez por aluno: sem isso, dois cliques simultâneos passariam do limite da semana
  perform pg_advisory_xact_lock(hashtextextended('consult:' || p_user::text, 0));

  select * into v_slot from public.consult_slots where id = p_slot;
  if not found then
    raise exception 'Esse horário não existe mais. Atualize a página.';
  end if;
  if v_slot.starts_at < now() + make_interval(hours => s.min_advance_hours) then
    raise exception 'Marque com pelo menos % horas de antecedência.', s.min_advance_hours;
  end if;
  if exists (
    select 1 from public.consult_bookings b
    where b.user_id = p_user and b.status = 'booked' and b.kind = p_kind
      and public.consult_week(b.starts_at) = public.consult_week(v_slot.starts_at)
  ) then
    raise exception 'Você já tem % nessa semana. Escolha um dia de outra semana.',
      case p_kind when 'consulta' then 'uma consulta' else 'um tira-dúvidas' end;
  end if;
  if not public.consult_window_free(v_slot.starts_at, v_minutes) then
    raise exception 'Esse horário não está mais livre para % minutos. Escolha outro.', v_minutes;
  end if;

  begin
    insert into public.consult_bookings (slot_id, user_id, topic, kind, starts_at, ends_at)
    values (p_slot, p_user, nullif(left(btrim(coalesce(p_topic, '')), 500), ''), p_kind,
      v_slot.starts_at, v_slot.starts_at + make_interval(mins => v_minutes))
    returning id into v_id;
  exception when unique_violation or exclusion_violation then
    raise exception 'Esse horário acabou de ser ocupado. Escolha outro.';
  end;

  return public.consult_booking_info(v_id);
end;
$$;
revoke all on function public.consult_book(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.consult_book(uuid, uuid, text, text) to service_role;

create or replace function public.consult_cancel(p_user uuid, p_booking uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  s public.consult_settings;
  b public.consult_bookings;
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
  if not v_admin and b.starts_at - now() < make_interval(hours => s.cancel_hours) then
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

-- 5) Agenda do instrutor: os dois blocos da consulta aparecem como marcados ----------------------------------------------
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
        select jsonb_build_object('id', b.id, 'kind', b.kind, 'topic', b.topic, 'name', p.full_name, 'email', p.email,
          'phone', p.phone, 'created_at', b.created_at, 'starts_at', b.starts_at,
          'duration_minutes', (extract(epoch from b.ends_at - b.starts_at) / 60)::integer, 'first', b.slot_id = sl.id)
        from public.consult_bookings b join public.profiles p on p.id = b.user_id
        where b.status = 'booked'
          and b.starts_at < sl.starts_at + make_interval(mins => sl.duration_minutes) and sl.starts_at < b.ends_at
        order by b.starts_at
        limit 1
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
