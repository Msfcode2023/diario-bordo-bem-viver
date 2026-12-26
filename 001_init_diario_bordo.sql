-- 001_init_diario_bordo.sql
create extension if not exists "pgcrypto";

do $$ begin
  create type public.perfil_role as enum ('motorista', 'coordenador', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.categoria_veiculo as enum ('carro_pequeno', 'caminhonete', 'ambulancia');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.status_viagem as enum ('em_andamento', 'concluida', 'cancelada');
exception when duplicate_object then null; end $$;

create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome_completo text not null,
  role public.perfil_role not null default 'motorista',
  cnh_mascarada text,
  validade_cnh date,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.veiculos (
  id uuid primary key default gen_random_uuid(),
  codigo_qr text not null unique,
  nome text not null,
  categoria public.categoria_veiculo not null,
  placa text not null unique,
  modelo text not null,
  ano int,
  km_atual numeric(12,1) not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.viagens (
  id uuid primary key default gen_random_uuid(),
  veiculo_id uuid not null references public.veiculos(id) on delete restrict,
  condutor_id uuid not null references public.perfis(id) on delete restrict,
  status public.status_viagem not null default 'em_andamento',
  saida_em timestamptz not null default now(),
  retorno_em timestamptz,
  km_saida numeric(12,1) not null,
  km_retorno numeric(12,1),
  destino text not null,
  finalidade text not null,
  checklist_saida jsonb not null default '{}'::jsonb,
  checklist_retorno jsonb not null default '{}'::jsonb,
  observacoes text,
  criado_em timestamptz not null default now(),
  constraint chk_km_retorno check (km_retorno is null or km_retorno >= km_saida),
  constraint chk_retorno_data check (retorno_em is null or retorno_em >= saida_em)
);

create table if not exists public.abastecimentos (
  id uuid primary key default gen_random_uuid(),
  veiculo_id uuid not null references public.veiculos(id) on delete restrict,
  condutor_id uuid not null references public.perfis(id) on delete restrict,
  viagem_id uuid references public.viagens(id) on delete set null,
  data_abastecimento timestamptz not null default now(),
  km_odometro numeric(12,1) not null,
  litros numeric(10,2) not null check (litros > 0),
  valor_total numeric(12,2) not null check (valor_total >= 0),
  combustivel text not null default 'gasolina',
  posto text,
  nota_fiscal_ref text,
  criado_em timestamptz not null default now()
);

create table if not exists public.manutencoes (
  id uuid primary key default gen_random_uuid(),
  veiculo_id uuid not null references public.veiculos(id) on delete restrict,
  tipo text not null check (tipo in ('preventiva', 'corretiva', 'revisao', 'emergencia')),
  descricao text not null,
  data_execucao date not null default current_date,
  km_execucao numeric(12,1) not null,
  custo numeric(12,2) not null default 0 check (custo >= 0),
  proxima_revisao_km numeric(12,1),
  proxima_revisao_data date,
  concluida boolean not null default true,
  criado_em timestamptz not null default now()
);

create table if not exists public.auditoria_lgpd (
  id bigserial primary key,
  ator_id uuid references auth.users(id),
  tabela text not null,
  acao text not null,
  registro_id text,
  detalhes jsonb not null default '{}'::jsonb,
  ocorrido_em timestamptz not null default now()
);

create index if not exists idx_viagens_veiculo_saida on public.viagens(veiculo_id, saida_em desc);
create index if not exists idx_viagens_status on public.viagens(status);
create index if not exists idx_abastecimentos_veiculo_data on public.abastecimentos(veiculo_id, data_abastecimento desc);
create index if not exists idx_manutencoes_veiculo_data on public.manutencoes(veiculo_id, data_execucao desc);

create or replace function public.meu_role()
returns public.perfil_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.perfis where id = auth.uid();
$$;

create or replace function public.atualizar_km_veiculo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_km numeric(12,1);
begin
  if tg_table_name = 'viagens' then
    v_id := new.veiculo_id;
    v_km := coalesce(new.km_retorno, new.km_saida);
  elsif tg_table_name = 'abastecimentos' then
    v_id := new.veiculo_id;
    v_km := new.km_odometro;
  elsif tg_table_name = 'manutencoes' then
    v_id := new.veiculo_id;
    v_km := new.km_execucao;
  end if;

  update public.veiculos
     set km_atual = greatest(km_atual, v_km)
   where id = v_id;

  insert into public.auditoria_lgpd (ator_id, tabela, acao, registro_id, detalhes)
  values (
    auth.uid(),
    tg_table_name,
    tg_op,
    new.id::text,
    jsonb_build_object('veiculo_id', v_id, 'km', v_km)
  );

  return new;
end;
$$;

drop trigger if exists trg_viagens_km on public.viagens;
create trigger trg_viagens_km
after insert or update on public.viagens
for each row execute function public.atualizar_km_veiculo();

drop trigger if exists trg_abastecimentos_km on public.abastecimentos;
create trigger trg_abastecimentos_km
after insert on public.abastecimentos
for each row execute function public.atualizar_km_veiculo();

drop trigger if exists trg_manutencoes_km on public.manutencoes;
create trigger trg_manutencoes_km
after insert on public.manutencoes
for each row execute function public.atualizar_km_veiculo();

create or replace view public.vw_painel_gerencial as
select
  v.id as veiculo_id,
  v.codigo_qr,
  v.nome,
  v.categoria,
  v.placa,
  v.km_atual,
  count(vg.id) filter (where vg.status = 'em_andamento') as viagens_abertas,
  count(vg.id) filter (where vg.saida_em >= now() - interval '30 days') as viagens_30d,
  coalesce(sum(vg.km_retorno - vg.km_saida) filter (where vg.status = 'concluida' and vg.retorno_em >= now() - interval '30 days'), 0) as km_rodados_30d,
  coalesce((
    select sum(a.valor_total) from public.abastecimentos a
    where a.veiculo_id = v.id and a.data_abastecimento >= now() - interval '30 days'
  ), 0) as gasto_combustivel_30d,
  coalesce((
    select sum(m.custo) from public.manutencoes m
    where m.veiculo_id = v.id and m.data_execucao >= (current_date - interval '30 days')
  ), 0) as gasto_manutencao_30d
from public.veiculos v
left join public.viagens vg on vg.veiculo_id = v.id
group by v.id;

alter table public.perfis enable row level security;
alter table public.veiculos enable row level security;
alter table public.viagens enable row level security;
alter table public.abastecimentos enable row level security;
alter table public.manutencoes enable row level security;
alter table public.auditoria_lgpd enable row level security;

create policy "perfis_select_proprio_ou_gestor"
on public.perfis for select
using (id = auth.uid() or public.meu_role() in ('coordenador', 'admin'));

create policy "perfis_update_admin"
on public.perfis for update
using (public.meu_role() = 'admin');

create policy "veiculos_select_autenticado"
on public.veiculos for select
using (auth.uid() is not null);

create policy "veiculos_write_gestor"
on public.veiculos for all
using (public.meu_role() in ('coordenador', 'admin'))
with check (public.meu_role() in ('coordenador', 'admin'));

create policy "viagens_select_autenticado"
on public.viagens for select
using (auth.uid() is not null);

create policy "viagens_insert_condutor"
on public.viagens for insert
with check (auth.uid() is not null and condutor_id = auth.uid());

create policy "viagens_update_proprio_ou_gestor"
on public.viagens for update
using (condutor_id = auth.uid() or public.meu_role() in ('coordenador', 'admin'));

create policy "abastecimentos_select_autenticado"
on public.abastecimentos for select
using (auth.uid() is not null);

create policy "abastecimentos_insert_condutor"
on public.abastecimentos for insert
with check (auth.uid() is not null and condutor_id = auth.uid());

create policy "manutencoes_select_autenticado"
on public.manutencoes for select
using (auth.uid() is not null);

create policy "manutencoes_write_gestor"
on public.manutencoes for all
using (public.meu_role() in ('coordenador', 'admin'))
with check (public.meu_role() in ('coordenador', 'admin'));

create policy "auditoria_select_gestor"
on public.auditoria_lgpd for select
using (public.meu_role() in ('coordenador', 'admin'));

insert into public.veiculos (codigo_qr, nome, categoria, placa, modelo, ano, km_atual)
values
  ('VEIC-CARRO-01', 'Carro Pequeno 01', 'carro_pequeno', 'BVV-1A01', 'Hatch Compacto', 2022, 0),
  ('VEIC-CARRO-02', 'Carro Pequeno 02', 'carro_pequeno', 'BVV-1A02', 'Hatch Compacto', 2023, 0),
  ('VEIC-CAM-03',   'Caminhonete 03',   'caminhonete',   'BVV-1A03', 'Cabine Dupla',   2022, 0),
  ('VEIC-AMB-04',   'Ambulância 04',    'ambulancia',    'BVV-1A04', 'Furgão Assist.', 2023, 0)
on conflict (codigo_qr) do nothing;