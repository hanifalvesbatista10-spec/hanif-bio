-- HANIF ALVES — SLIDES DO MÓDULO (apresentação da Canva aberta dentro da área do aluno)
-- Cada módulo pode ter um link de apresentação. Fica numa tabela própria, e não em product_modules, porque o
-- aluno lê o nome do módulo desde a compra, mas os slides são conteúdo: seguem a mesma trava das aulas
-- (garantia de 7 dias, SQL 30). Só o administrador grava. O banco só aceita link de visualização da Canva,
-- nunca o de edição.
-- Migration incremental e idempotente (exige a 30 e a 55). Execute no SQL Editor do Supabase.

create table if not exists public.module_slides (
  module_id uuid primary key references public.product_modules(id) on delete cascade,
  url text not null check (url ~ '^https://www\.canva\.com/design/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)?/(view|watch)$'),
  updated_at timestamptz not null default now()
);

alter table public.module_slides enable row level security;

drop policy if exists "admin module slides full" on public.module_slides;
create policy "admin module slides full"
on public.module_slides for all
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "students read released module slides" on public.module_slides;
create policy "students read released module slides"
on public.module_slides for select
to authenticated
using (
  exists (
    select 1
    from public.product_modules m
    join public.user_products up on up.product_id = m.product_id
    join public.products p on p.id = m.product_id
    where m.id = module_slides.module_id
      and up.user_id = auth.uid()
      and up.access_status = 'active'
      and not public.access_hold_active(up.granted_at, up.hold_released_at, p.access_hold_enabled)
  )
);

revoke all on public.module_slides from anon;
grant select, insert, update, delete on public.module_slides to authenticated;
