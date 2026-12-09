-- =====================================================================
-- VendoMais — Central de notificações da loja
-- Execute UMA vez no Supabase > SQL Editor.
-- Seguro para reexecução; preserva vendas, clientes e produtos existentes.
-- =====================================================================

-- Compatibilidade: o painel trabalha com estes status de venda.
alter table public.vendas
  add column if not exists status text not null default 'Pendente';

-- Status operacional da loja (controlado pela dona no painel).
alter table public.configuracoes_loja
  add column if not exists loja_aberta boolean not null default true;

-- Impede novos pedidos de clientes quando a loja estiver fechada.
-- Vendas registradas pela administradora continuam permitidas.
create or replace function public.bloquear_pedido_com_loja_fechada()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_aberta boolean;
begin
  if not public.is_admin() then
    select loja_aberta into v_aberta
    from public.configuracoes_loja
    where id = 1;

    if coalesce(v_aberta, true) = false then
      raise exception 'A loja está fechada no momento e não está recebendo pedidos.';
    end if;
  end if;

  return new;
end;
$fn$;

drop trigger if exists trg_bloquear_pedido_com_loja_fechada on public.vendas;
create trigger trg_bloquear_pedido_com_loja_fechada
  before insert on public.vendas
  for each row execute function public.bloquear_pedido_com_loja_fechada();


do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendas'::regclass
      and conname = 'vendas_status_valido'
  ) then
    alter table public.vendas
      add constraint vendas_status_valido
      check (status in ('Pendente', 'Pago', 'Enviado', 'Entregue', 'Cancelado'));
  end if;
end $$;

create table if not exists public.notificacoes (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.perfis_admin(id) on delete cascade,
  tipo text not null check (tipo in ('novo_pedido', 'status_pedido', 'estoque_baixo')),
  titulo text not null check (char_length(titulo) between 1 and 120),
  mensagem text not null check (char_length(mensagem) between 1 and 500),
  referencia_id uuid,
  lida boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notificacoes_admin_data_idx
  on public.notificacoes (admin_id, created_at desc);
create index if not exists notificacoes_admin_nao_lidas_idx
  on public.notificacoes (admin_id, lida)
  where lida = false;

alter table public.notificacoes enable row level security;

revoke all on public.notificacoes from anon, authenticated;
grant select on public.notificacoes to authenticated;
grant update (lida) on public.notificacoes to authenticated;

drop policy if exists notificacoes_admin_select on public.notificacoes;
create policy notificacoes_admin_select
  on public.notificacoes
  for select to authenticated
  using (admin_id = (select auth.uid()));

drop policy if exists notificacoes_admin_update on public.notificacoes;
create policy notificacoes_admin_update
  on public.notificacoes
  for update to authenticated
  using (admin_id = (select auth.uid()))
  with check (admin_id = (select auth.uid()));

-- Trigger de novo pedido: roda dentro da transação que registra a venda.
create or replace function public.notificar_nova_venda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notificacoes
    (admin_id, tipo, titulo, mensagem, referencia_id)
  select
    pa.id,
    'novo_pedido',
    'Nova venda ou pedido registrado',
    left(
      'Pedido #' || upper(left(new.id::text, 8)) ||
      ' de ' || new.cliente_nome ||
      ' — R$ ' || to_char(new.valor_total, 'FM999G999G990D00'),
      500
    ),
    new.id
  from public.perfis_admin pa
  where new.status = 'Pendente'
    and new.valor_produtos > 0
    and (tg_op = 'INSERT' or (tg_op = 'UPDATE' and old.valor_produtos = 0));

  return new;
end;
$$;

drop trigger if exists trg_notificar_nova_venda on public.vendas;
create trigger trg_notificar_nova_venda
  after insert or update of valor_total on public.vendas
  for each row execute function public.notificar_nova_venda();

-- Mudanças de status do pedido.
create or replace function public.notificar_status_venda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from new.status then
    insert into public.notificacoes
      (admin_id, tipo, titulo, mensagem, referencia_id)
    select
      pa.id,
      'status_pedido',
      'Status do pedido atualizado',
      left(
        'Pedido #' || upper(left(new.id::text, 8)) ||
        ': ' || old.status || ' → ' || new.status ||
        ' (' || new.cliente_nome || ').',
        500
      ),
      new.id
    from public.perfis_admin pa;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notificar_status_venda on public.vendas;
create trigger trg_notificar_status_venda
  after update of status on public.vendas
  for each row execute function public.notificar_status_venda();

-- Alerta quando uma variação cruza o limite de estoque baixo (2 unidades).
create or replace function public.notificar_estoque_baixo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
begin
  if old.quantidade_estoque > 2 and new.quantidade_estoque <= 2 then
    select nome into v_nome
    from public.produtos
    where id = new.produto_id;

    insert into public.notificacoes
      (admin_id, tipo, titulo, mensagem)
    select
      pa.id,
      'estoque_baixo',
      'Estoque baixo',
      left(
        coalesce(v_nome, 'Produto') ||
        ' — tamanho ' || new.tamanho ||
        ': restam ' || new.quantidade_estoque || ' unidade(s).',
        500
      )
    from public.perfis_admin pa;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notificar_estoque_baixo on public.produto_variacoes;
create trigger trg_notificar_estoque_baixo
  after update of quantidade_estoque on public.produto_variacoes
  for each row execute function public.notificar_estoque_baixo();

-- Supabase Realtime: permite receber novos avisos sem recarregar a página.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notificacoes'
     ) then
    alter publication supabase_realtime add table public.notificacoes;
  end if;
end $$;

-- Observação: as notificações são criadas somente pelos triggers no banco.
-- O navegador não recebe permissão para inserir nem apagar notificações.
