-- ════════════════════════════════════════════════════════════════════════════════════════
-- VIGA — Obras: lista e controle de materiais (status, chegada, conferência, NF/proposta, troca)
-- Só adiciona tabelas novas; nada existente é alterado. Supabase → SQL Editor → colar tudo → Run.
-- ════════════════════════════════════════════════════════════════════════════════════════

create table if not exists public.obra_materiais (
  id uuid primary key default gen_random_uuid(),
  obra_id uuid not null references public.obras(id) on delete cascade,
  item text not null,                     -- nome do material
  descricao text,                         -- especificação: marca, modelo, medida, cor...
  categoria text,
  ambiente text,                          -- onde vai ser usado (texto livre)
  quantidade numeric not null default 1,
  unidade text not null default 'un',
  valor_unitario numeric,                 -- vazio = ainda sem preço
  fornecedor text,                        -- loja / fornecedor
  status text not null default 'a_comprar'
    check (status in ('a_comprar', 'em_cotacao', 'comprado', 'recebido', 'em_troca', 'cancelado')),
  data_compra date,
  data_prevista date,                     -- chegada prevista na obra
  data_chegada date,                      -- chegada real
  conferido boolean not null default false,       -- "OK": chegou certo e foi conferido
  conferido_por uuid references public.usuarios(id) on delete set null,
  conferido_em timestamptz,
  observacao text,
  -- troca: a linha original guarda o ocorrido; a linha nova (troca_de) é o novo ciclo de compra/recebimento
  troca_de uuid references public.obra_materiais(id) on delete set null,
  ocorrido text,
  motivo_troca text,
  origem text not null default 'manual',  -- manual | orcamento
  estoque_item_id uuid,                   -- reservado: ligação futura com Suprimentos/estoque
  criado_por uuid references public.usuarios(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists obra_materiais_obra_idx on public.obra_materiais(obra_id);
create index if not exists obra_materiais_status_idx on public.obra_materiais(status);
create index if not exists obra_materiais_troca_idx on public.obra_materiais(troca_de);

create table if not exists public.obra_material_anexos (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.obra_materiais(id) on delete cascade,
  tipo text not null default 'nf' check (tipo in ('nf', 'proposta', 'foto', 'outro')),
  nome text not null,
  caminho text not null,                  -- caminho dentro do bucket obra-materiais
  tamanho bigint,
  mime text,
  enviado_por uuid references public.usuarios(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists obra_material_anexos_idx on public.obra_material_anexos(material_id);

-- Acesso: quem tem o módulo Obras (a lista traz preços). O portal do cliente lê pelo servidor (chave de serviço).
do $$
declare t text;
begin
  foreach t in array array['obra_materiais', 'obra_material_anexos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists modulo_obras on public.%I', t);
    execute format('create policy modulo_obras on public.%I for all to authenticated using (public.has_module(''obras'')) with check (public.has_module(''obras''))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Arquivos (NF, proposta de compra, fotos): bucket privado, abre por link assinado
insert into storage.buckets (id, name, public, file_size_limit)
values ('obra-materiais', 'obra-materiais', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

drop policy if exists storage_obra_materiais on storage.objects;
create policy storage_obra_materiais on storage.objects for all to authenticated
  using (bucket_id = 'obra-materiais' and public.has_module('obras'))
  with check (bucket_id = 'obra-materiais' and public.has_module('obras'));
