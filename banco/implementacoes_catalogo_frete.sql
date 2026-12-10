-- VendoMais: categorias, público dos produtos e frete por CEP/gasolina
-- Execute uma vez em Supabase > SQL Editor.
alter table public.configuracoes_loja
  add column if not exists cep_origem text not null default '',
  add column if not exists preco_gasolina numeric(10,2) not null default 0;

-- Público separado para não exigir alteração na view vw_catalogo_completo.
create table if not exists public.produto_audiencias (
  produto_id uuid primary key references public.produtos(id) on delete cascade,
  genero text not null default 'Unissex'
    check (genero in ('Feminino','Masculino','Unissex'))
);
alter table public.produto_audiencias enable row level security;
drop policy if exists produto_audiencias_public_read on public.produto_audiencias;
create policy produto_audiencias_public_read on public.produto_audiencias
  for select to anon, authenticated using (true);
drop policy if exists produto_audiencias_admin_write on public.produto_audiencias;
create policy produto_audiencias_admin_write on public.produto_audiencias
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.produto_audiencias to anon, authenticated;
grant insert, update, delete on public.produto_audiencias to authenticated;

-- Renomeia Calçados para Lingerie sem perder produtos vinculados à categoria.
update public.categorias
set nome = 'Lingerie'
where lower(nome) in ('calçados','calcados');

-- Cria Casa e Outros apenas se ainda não existirem.
insert into public.categorias(nome)
select 'Casa'
where not exists (select 1 from public.categorias where lower(nome)='casa');
insert into public.categorias(nome)
select 'Outros'
where not exists (select 1 from public.categorias where lower(nome)='outros');

-- Subcategorias sugeridas para Outros e itens domésticos em Casa.
insert into public.subcategorias(nome,categoria_id)
select x.nome,c.id
from (values
 ('Acessórios','Outros'),('Bolsas','Outros'),('Bijuterias','Outros'),
 ('Presentes','Outros'),('Utilidades','Outros'),
 ('Capas de mesa','Casa'),('Panos de prato','Casa'),('Decoração','Casa'),('Organização','Casa')
) as x(nome,categoria)
join public.categorias c on lower(c.nome)=lower(x.categoria)
where not exists (
  select 1 from public.subcategorias s
  where s.categoria_id=c.id and lower(s.nome)=lower(x.nome)
);

-- Sobrecarga da RPC: usa a rotina original para validar cliente, estoque e pagamento,
-- e grava o frete calculado no checkout dentro da mesma transação.
create or replace function public.finalizar_pedido_cliente(
  p_itens jsonb,
  p_frete_tipo text,
  p_forma_pagamento text,
  p_valor_frete numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_frete_tipo not in ('retirada','local','envio') then
    raise exception 'Tipo de frete inválido.';
  end if;
  if p_valor_frete is null or p_valor_frete < 0 then
    raise exception 'Valor de frete inválido.';
  end if;

  v_id := public.finalizar_pedido_cliente(
    p_itens,
    p_frete_tipo,
    p_forma_pagamento
  );

  update public.vendas
  set valor_frete = round(p_valor_frete,2),
      valor_total = round(coalesce(valor_produtos,0) + round(p_valor_frete,2),2)
  where id = v_id;

  if not found then
    raise exception 'Pedido não encontrado para atualizar o frete.';
  end if;
  return v_id;
end;
$$;

revoke all on function public.finalizar_pedido_cliente(jsonb,text,text,numeric) from public;
grant execute on function public.finalizar_pedido_cliente(jsonb,text,text,numeric) to authenticated;
