-- Orçamentos adicionais dentro da obra + arquivos anexados ao orçamento.
-- Rodar no Supabase (SQL Editor). Pode rodar mais de uma vez sem problema.

-- 1) Adicionais: um orçamento comum ligado à obra por uma coluna própria (a ligação "obra_id"
--    continua sendo só a do orçamento original, que gerou a obra).
alter table orcamentos add column if not exists adicional_obra_id uuid references obras(id) on delete set null;
alter table orcamentos add column if not exists titulo_adicional text;
create index if not exists orcamentos_adicional_obra_idx on orcamentos (adicional_obra_id);

-- 2) Arquivos do orçamento (projetos que o cliente manda, referências, fotos...)
create table if not exists orcamento_anexos (
  id uuid primary key default gen_random_uuid(),
  orcamento_id uuid not null references orcamentos(id) on delete cascade,
  tipo text not null default 'projeto' check (tipo in ('projeto','documento','foto','outro')),
  nome text not null,
  caminho text not null,
  tamanho bigint,
  mime text,
  enviado_por uuid references usuarios(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists orcamento_anexos_orcamento_idx on orcamento_anexos (orcamento_id);

alter table orcamento_anexos enable row level security;
drop policy if exists orcamento_anexos_modulo on orcamento_anexos;
create policy orcamento_anexos_modulo on orcamento_anexos for all to authenticated
  using (public.has_module('orcamento') or public.has_module('obras'))
  with check (public.has_module('orcamento') or public.has_module('obras'));
revoke all on orcamento_anexos from anon;
grant select, insert, update, delete on orcamento_anexos to authenticated;

-- 3) Pasta privada dos arquivos (50 MB por arquivo)
insert into storage.buckets (id, name, public, file_size_limit)
values ('orcamento-anexos', 'orcamento-anexos', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists orcamento_anexos_arquivos on storage.objects;
create policy orcamento_anexos_arquivos on storage.objects for all to authenticated
  using (bucket_id = 'orcamento-anexos' and (public.has_module('orcamento') or public.has_module('obras')))
  with check (bucket_id = 'orcamento-anexos' and (public.has_module('orcamento') or public.has_module('obras')));

notify pgrst, 'reload schema';
