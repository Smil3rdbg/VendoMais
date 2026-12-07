-- =====================================================================
-- VendoMais — Schema Supabase Normalizado (3FN) | Idempotente
-- Cole no SQL Editor do Supabase e execute.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1) TABELAS DE DOMÍNIO E CONFIGURAÇÃO
-- ---------------------------------------------------------------------

-- Administradora (preenchida APENAS via SQL Editor)
create table if not exists public.perfis_admin (
  id        uuid primary key references auth.users(id) on delete cascade,
  nome      text not null check (char_length(btrim(nome)) between 1 and 80),
  email     text not null unique,
  criado_em timestamptz not null default now()
);

-- Configurações da loja: linha única (id = 1)
create table if not exists public.configuracoes_loja (
  id                 int primary key default 1,
  nome_loja          text not null default 'VendoMais' check (char_length(nome_loja) between 1 and 80),
  nome_vendedora     text not null default 'Ana'       check (char_length(nome_vendedora) between 1 and 60),
  whatsapp_comercial text not null default ''          check (whatsapp_comercial ~ '^[0-9]{0,13}$'),
  frete_retirada     numeric(10,2) not null default 0.00 check (frete_retirada >= 0 and frete_retirada <= 10000),
  frete_local        numeric(10,2) not null default 0.00 check (frete_local    >= 0 and frete_local    <= 10000),
  frete_envio        numeric(10,2) not null default 0.00 check (frete_envio    >= 0 and frete_envio    <= 10000),
  atualizado_em      timestamptz not null default now(),
  constraint single_row check (id = 1)
);
insert into public.configuracoes_loja (id) values (1) on conflict do nothing;

-- Domínio: Categorias e Subcategorias (3FN)
create table if not exists public.categorias (
  id   serial primary key,
  nome text not null unique check (char_length(btrim(nome)) between 1 and 50)
);

create table if not exists public.subcategorias (
  id           serial primary key,
  categoria_id int references public.categorias(id) on delete cascade,
  nome         text not null check (char_length(btrim(nome)) between 1 and 60),
  unique (categoria_id, nome)
);

-- Popula categorias e subcategorias iniciais do projeto
insert into public.categorias (nome)
values ('Roupas'), ('Calçados'), ('Acessórios'), ('Outros')
on conflict (nome) do nothing;

insert into public.subcategorias (categoria_id, nome)
select c.id, s.nome
from public.categorias c
cross join (
  values
    ('Geral'),
    ('Camisetas & Blusas'),
    ('Calças & Alfaiataria'),
    ('Vestidos & Conjuntos'),
    ('Casacos & Jaquetas'),
    ('Moda Íntima & Praia')
) as s(nome)
where c.nome = 'Roupas'
on conflict (categoria_id, nome) do nothing;

insert into public.subcategorias (categoria_id, nome)
select id, 'Geral' from public.categorias where nome <> 'Roupas'
on conflict (categoria_id, nome) do nothing;

-- ---------------------------------------------------------------------
-- 2) CATÁLOGO NORMALIZADO (PRODUTOS + VARIAÇÕES DE TAMANHO/ESTOQUE)
-- ---------------------------------------------------------------------

create table if not exists public.produtos (
  id               uuid primary key default gen_random_uuid(),
  categoria_id     int not null references public.categorias(id) on delete restrict,
  subcategoria_id  int references public.subcategorias(id) on delete set null,
  nome             text not null check (char_length(btrim(nome)) between 1 and 120),
  descricao        text not null default '' check (char_length(descricao) <= 1000),
  preco            numeric(10,2) not null check (preco >= 0 and preco <= 100000),
  frete_especifico numeric(10,2) check (frete_especifico is null or (frete_especifico >= 0 and frete_especifico <= 10000)),
  foto_url         text not null default '' check (char_length(foto_url) <= 500 and (foto_url = '' or foto_url ~ '^https://')),
  ativo            boolean not null default true,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);

-- 1FN: Cada grade/tamanho é uma linha independente com seu próprio estoque
create table if not exists public.produto_variacoes (
  id                 uuid primary key default gen_random_uuid(),
  produto_id         uuid not null references public.produtos(id) on delete cascade,
  tamanho            text not null default 'Único' check (
                       tamanho in ('PP','P','M','G','GG','G1','Único','34','36','38','40','42','44')
                     ),
  quantidade_estoque integer not null default 0 check (quantidade_estoque >= 0 and quantidade_estoque <= 100000),
  atualizado_em      timestamptz not null default now(),
  constraint uq_produto_tamanho unique (produto_id, tamanho)
);

-- ---------------------------------------------------------------------
-- 3) CLIENTES E VENDAS NORMALIZADAS (CABEÇALHO + ITENS)
-- ---------------------------------------------------------------------

create table if not exists public.clientes (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null check (char_length(btrim(nome)) between 1 and 80),
  telefone    text not null default '' check (telefone ~ '^[0-9]{0,13}$'),
  email       text not null default '' check (char_length(email) <= 120),
  endereco    text not null default '' check (char_length(endereco) <= 200),
  observacoes text not null default '' check (char_length(observacoes) <= 500),
  criado_em   timestamptz not null default now()
);

create table if not exists public.vendas (
  id              uuid primary key default gen_random_uuid(),
  cliente_id      uuid references public.clientes(id) on delete set null,
  cliente_nome    text not null check (char_length(btrim(cliente_nome)) between 1 and 80),
  valor_produtos  numeric(10,2) not null check (valor_produtos >= 0),
  valor_frete     numeric(10,2) not null default 0 check (valor_frete >= 0),
  valor_total     numeric(10,2) not null check (valor_total >= 0),
  forma_pagamento text not null check (forma_pagamento in ('Pix','Cartão','Dinheiro','Outro')),
  data_venda      timestamptz not null default now(),
  constraint vendas_total_confere check (valor_total = valor_produtos + valor_frete)
);

-- 1FN / 3FN: Resolve N:N entre vendas e variações, guardando o preço histórico
create table if not exists public.venda_itens (
  id             uuid primary key default gen_random_uuid(),
  venda_id       uuid not null references public.vendas(id) on delete cascade,
  variacao_id    uuid references public.produto_variacoes(id) on delete set null,
  produto_nome   text not null check (char_length(btrim(produto_nome)) between 1 and 120),
  tamanho        text not null default 'Único' check (char_length(tamanho) <= 10),
  quantidade     integer not null check (quantidade >= 1 and quantidade <= 10000),
  preco_unitario numeric(10,2) not null check (preco_unitario >= 0),
  subtotal       numeric(10,2) generated always as (round(quantidade * preco_unitario, 2)) stored
);

-- Índices para performance de busca e relatórios
create index if not exists produtos_ativo_criado_idx  on public.produtos (ativo, criado_em desc);
create index if not exists produtos_categoria_idx     on public.produtos (categoria_id);
create index if not exists variacoes_produto_idx      on public.produto_variacoes (produto_id);
create index if not exists vendas_data_idx            on public.vendas (data_venda desc);
create index if not exists vendas_cliente_idx         on public.vendas (cliente_id);
create index if not exists venda_itens_venda_idx      on public.venda_itens (venda_id);
create index if not exists venda_itens_variacao_idx   on public.venda_itens (variacao_id);

-- ---------------------------------------------------------------------
-- 4) VIEWS DE APOIO (FACILITA CONSULTAS NO FRONTEND E RELATÓRIOS)
-- ---------------------------------------------------------------------

create or replace view public.vw_catalogo_completo with (security_invoker = on) as
select
  p.id,
  p.nome,
  p.descricao,
  c.nome as categoria,
  coalesce(s.nome, 'Geral') as subcategoria,
  p.preco,
  p.frete_especifico,
  p.foto_url,
  p.ativo,
  p.criado_em,
  coalesce(sum(v.quantidade_estoque), 0)::int as estoque_total,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'variacao_id', v.id,
        'tamanho', v.tamanho,
        'estoque', v.quantidade_estoque
      ) order by v.tamanho
    ) filter (where v.id is not null),
    '[]'::jsonb
  ) as grade
from public.produtos p
join public.categorias c on c.id = p.categoria_id
left join public.subcategorias s on s.id = p.subcategoria_id
left join public.produto_variacoes v on v.produto_id = p.id
group by p.id, c.nome, s.nome;

-- ---------------------------------------------------------------------
-- 5) FUNÇÕES E TRIGGERS
-- ---------------------------------------------------------------------

create or replace function public.set_atualizado_em()
returns trigger language plpgsql set search_path = public as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

drop trigger if exists trg_produtos_atualizado on public.produtos;
create trigger trg_produtos_atualizado before update on public.produtos
  for each row execute function public.set_atualizado_em();

drop trigger if exists trg_variacoes_atualizado on public.produto_variacoes;
create trigger trg_variacoes_atualizado before update on public.produto_variacoes
  for each row execute function public.set_atualizado_em();

drop trigger if exists trg_config_atualizado on public.configuracoes_loja;
create trigger trg_config_atualizado before update on public.configuracoes_loja
  for each row execute function public.set_atualizado_em();

-- Verificação de administrador
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis_admin where id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Registra venda + itens normalizados + baixa estoque por variação de forma ATÔMICA
-- p_itens aceita: [{"variacao_id":"<uuid>","quantidade":2}]
-- OU compatibilidade retroativa: [{"produto_id":"<uuid>","tamanho":"M","quantidade":2}]
create or replace function public.registrar_venda_e_baixar_estoque(
  p_cliente_id      uuid,
  p_cliente_nome    text,
  p_itens           jsonb,
  p_valor_frete     numeric,
  p_forma_pagamento text
)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_item     jsonb;
  v_var      public.produto_variacoes%rowtype;
  v_prod     public.produtos%rowtype;
  v_qtd      int;
  v_sub      numeric(10,2) := 0;
  v_nome     text;
  v_frete    numeric(10,2);
  v_venda_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
    raise exception 'Informe de 1 a 50 itens.';
  end if;

  if p_valor_frete is null or p_valor_frete < 0 or p_valor_frete > 10000 then
    raise exception 'Frete inválido.';
  end if;

  if p_forma_pagamento is null or p_forma_pagamento not in ('Pix','Cartão','Dinheiro','Outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;

  v_frete := round(p_valor_frete, 2);
  v_nome  := left(btrim(coalesce(p_cliente_nome, '')), 80);

  if v_nome = '' and p_cliente_id is not null then
    select nome into v_nome from public.clientes where id = p_cliente_id;
  end if;

  if coalesce(v_nome, '') = '' then
    raise exception 'Informe o nome do cliente.';
  end if;

  -- Cria o cabeçalho da venda primeiro (valores atualizados ao final do loop)
  insert into public.vendas (
    cliente_id, cliente_nome, valor_produtos, valor_frete, valor_total, forma_pagamento
  )
  values (p_cliente_id, v_nome, 0, v_frete, v_frete, p_forma_pagamento)
  returning id into v_venda_id;

  for v_item in select value from jsonb_array_elements(p_itens) loop
    if coalesce(v_item->>'quantidade', '') !~ '^[0-9]{1,5}$' then
      raise exception 'Quantidade inválida.';
    end if;

    v_qtd := (v_item->>'quantidade')::int;
    if v_qtd < 1 then
      raise exception 'Quantidade deve ser maior que zero.';
    end if;

    -- Busca e trava a variação (por variacao_id direto ou por produto_id + tamanho)
    if coalesce(v_item->>'variacao_id', '') ~ '^[0-9a-fA-F-]{36}$' then
      select * into v_var
      from public.produto_variacoes
      where id = (v_item->>'variacao_id')::uuid
      for update;
    elsif coalesce(v_item->>'produto_id', '') ~ '^[0-9a-fA-F-]{36}$' then
      select * into v_var
      from public.produto_variacoes
      where produto_id = (v_item->>'produto_id')::uuid
        and tamanho = coalesce(nullif(btrim(v_item->>'tamanho'), ''), 'Único')
      for update;
    else
      raise exception 'Identificador de produto/variação inválido.';
    end if;

    if not found then
      raise exception 'Variação de tamanho não encontrada.';
    end if;

    select * into v_prod from public.produtos where id = v_var.produto_id;
    if not found or not v_prod.ativo then
      raise exception 'Produto "%" está indisponível.', coalesce(v_prod.nome, 'desconhecido');
    end if;

    if v_var.quantidade_estoque < v_qtd then
      raise exception 'Estoque insuficiente para "%" (Tamanho %). Disponível: %.',
        v_prod.nome, v_var.tamanho, v_var.quantidade_estoque;
    end if;

    -- Baixa estoque exato da variação
    update public.produto_variacoes
    set quantidade_estoque = quantidade_estoque - v_qtd
    where id = v_var.id;

    -- Insere item normalizado na tabela venda_itens
    insert into public.venda_itens (
      venda_id, variacao_id, produto_nome, tamanho, quantidade, preco_unitario
    )
    values (
      v_venda_id, v_var.id, v_prod.nome, v_var.tamanho, v_qtd, v_prod.preco
    );

    v_sub := v_sub + round(v_prod.preco * v_qtd, 2);
  end loop;

  -- Atualiza os totais consolidados da venda (satisfaz constraint vendas_total_confere)
  update public.vendas
  set valor_produtos = v_sub,
      valor_total    = v_sub + v_frete
  where id = v_venda_id;

  return v_venda_id;
end $$;

revoke all on function public.registrar_venda_e_baixar_estoque(uuid,text,jsonb,numeric,text) from public, anon;
grant execute on function public.registrar_venda_e_baixar_estoque(uuid,text,jsonb,numeric,text) to authenticated;

-- ---------------------------------------------------------------------
-- 6) PRIVILÉGIOS E ROW LEVEL SECURITY (RLS)
-- ---------------------------------------------------------------------

revoke all on
  public.perfis_admin,
  public.configuracoes_loja,
  public.categorias,
  public.subcategorias,
  public.produtos,
  public.produto_variacoes,
  public.clientes,
  public.vendas,
  public.venda_itens
from anon, authenticated;

grant select on
  public.configuracoes_loja,
  public.categorias,
  public.subcategorias,
  public.produtos,
  public.produto_variacoes,
  public.vw_catalogo_completo
to anon, authenticated;

grant select on public.perfis_admin to authenticated;
grant select, update on public.configuracoes_loja to authenticated;
grant insert, update, delete on
  public.categorias,
  public.subcategorias,
  public.produtos,
  public.produto_variacoes
to authenticated;
grant select, insert, update, delete on
  public.clientes,
  public.vendas,
  public.venda_itens
to authenticated;

alter table public.perfis_admin       enable row level security;
alter table public.configuracoes_loja enable row level security;
alter table public.categorias         enable row level security;
alter table public.subcategorias      enable row level security;
alter table public.produtos           enable row level security;
alter table public.produto_variacoes  enable row level security;
alter table public.clientes           enable row level security;
alter table public.vendas             enable row level security;
alter table public.venda_itens        enable row level security;

-- perfis_admin
drop policy if exists perfis_admin_select on public.perfis_admin;
create policy perfis_admin_select on public.perfis_admin for select to authenticated
  using ((select auth.uid()) = id);

-- configuracoes_loja
drop policy if exists config_select_publico on public.configuracoes_loja;
create policy config_select_publico on public.configuracoes_loja for select to anon, authenticated using (true);
drop policy if exists config_update_admin on public.configuracoes_loja;
create policy config_update_admin on public.configuracoes_loja for update to authenticated
  using (public.is_admin()) with check (public.is_admin() and id = 1);

-- categorias e subcategorias (leitura pública; escrita admin)
drop policy if exists categorias_select on public.categorias;
create policy categorias_select on public.categorias for select to anon, authenticated using (true);
drop policy if exists categorias_admin on public.categorias;
create policy categorias_admin on public.categorias for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists subcategorias_select on public.subcategorias;
create policy subcategorias_select on public.subcategorias for select to anon, authenticated using (true);
drop policy if exists subcategorias_admin on public.subcategorias;
create policy subcategorias_admin on public.subcategorias for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- produtos
drop policy if exists produtos_select_anon on public.produtos;
create policy produtos_select_anon on public.produtos for select to anon using (ativo = true);
drop policy if exists produtos_select_auth on public.produtos;
create policy produtos_select_auth on public.produtos for select to authenticated using (ativo = true or public.is_admin());
drop policy if exists produtos_admin on public.produtos;
create policy produtos_admin on public.produtos for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- produto_variacoes (público só vê variações de produtos ativos)
drop policy if exists variacoes_select_publico on public.produto_variacoes;
create policy variacoes_select_publico on public.produto_variacoes for select to anon, authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.produtos p where p.id = produto_id and p.ativo = true
    )
  );
drop policy if exists variacoes_admin on public.produto_variacoes;
create policy variacoes_admin on public.produto_variacoes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- clientes (somente admin)
drop policy if exists clientes_admin on public.clientes;
create policy clientes_admin on public.clientes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- vendas (somente admin)
drop policy if exists vendas_admin on public.vendas;
create policy vendas_admin on public.vendas for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- venda_itens (somente admin)
drop policy if exists venda_itens_admin on public.venda_itens;
create policy venda_itens_admin on public.venda_itens for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 7) STORAGE: BUCKET DE FOTOS
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalogo-fotos', 'catalogo-fotos', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "catalogo_fotos_select" on storage.objects;
create policy "catalogo_fotos_select" on storage.objects for select to anon, authenticated
  using (bucket_id = 'catalogo-fotos');
drop policy if exists "catalogo_fotos_insert" on storage.objects;
create policy "catalogo_fotos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'catalogo-fotos' and public.is_admin());
drop policy if exists "catalogo_fotos_update" on storage.objects;
create policy "catalogo_fotos_update" on storage.objects for update to authenticated
  using (bucket_id = 'catalogo-fotos' and public.is_admin()) with check (bucket_id = 'catalogo-fotos' and public.is_admin());
drop policy if exists "catalogo_fotos_delete" on storage.objects;
create policy "catalogo_fotos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'catalogo-fotos' and public.is_admin());

-- ---------------------------------------------------------------------
-- 8) VINCULAR A DONA COMO ADMIN (rode APÓS criar o usuário no Auth)
-- ---------------------------------------------------------------------
-- insert into public.perfis_admin (id, nome, email)
-- select id, 'Ana', email from auth.users where email = 'email-da-dona@exemplo.com'
-- on conflict (id) do nothing;