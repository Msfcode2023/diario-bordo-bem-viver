-- Alternativa estrutural: cadastro de motoristas sem exigir auth.users
create table if not exists public.motoristas (
  id uuid primary key default gen_random_uuid(),
  nome_completo text not null unique,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

alter table public.viagens
  add column if not exists motorista_id uuid references public.motoristas(id) on delete restrict;

alter table public.motoristas enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'motoristas' and policyname = 'motoristas_select_authenticated'
  ) then
    create policy motoristas_select_authenticated
      on public.motoristas for select
      to authenticated
      using (true);
  end if;
end $$;

insert into public.motoristas (nome_completo)
values
  ('Warlei Alves'),
  ('Ederson Arruda'),
  ('Marcos Maciel'),
  ('Jhefferson'),
  ('Claudemir Telles'),
  ('Josmar Paz')
on conflict (nome_completo) do nothing;
