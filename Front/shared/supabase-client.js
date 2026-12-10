
/* VendoMais v2 — Supabase Client
   Compatível com pagina_inicial/script.js e Login/login.js.
   Nunca utilizar service_role no navegador.
*/

import { createClient } from
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

import {
  SUPABASE_URL,
  SUPABASE_ANON_KEY
} from '/Front/shared/config.js';

/* =====================================================
   CLIENTE
===================================================== */

function validarChave(key) {
  if (typeof key !== 'string' || !key.trim()) {
    throw new Error('Configure SUPABASE_ANON_KEY.');
  }

  if (key.startsWith('sb_secret_')) {
    throw new Error('Chave secreta não pode ser usada no navegador.');
  }

  if (key.split('.').length === 3) {
    try {
      const payload = JSON.parse(
        atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
      );

      if (payload.role === 'service_role') {
        throw new Error('Nunca utilize service_role no front-end.');
      }
    } catch (e) {
      if (e.message.includes('service_role')) throw e;
    }
  }
}

if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL || '')) {
  throw new Error('SUPABASE_URL inválida em config.js.');
}

validarChave(SUPABASE_ANON_KEY);

export const sb = createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);

/* =====================================================
   UTILITÁRIOS
===================================================== */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BUCKET = 'catalogo-fotos';

const PAGAMENTOS = ['Pix', 'Cartão', 'Dinheiro', 'Outro'];

const STATUS = [
  'Pendente',
  'Pago',
  'Enviado',
  'Entregue',
  'Cancelado'
];

const EXTENSOES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

const texto = (v, max = 500) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim()
    .slice(0, max);

const numero = (v, nome, max = 100000) => {
  const n = Number(String(v ?? 0).replace(',', '.'));

  if (!Number.isFinite(n) || n < 0 || n > max) {
    throw new Error(`${nome} inválido.`);
  }

  return Math.round(n * 100) / 100;
};

const inteiro = (v, nome, max = 100000) => {
  const n = numero(v, nome, max);

  if (!Number.isInteger(n)) {
    throw new Error(`${nome} deve ser inteiro.`);
  }

  return n;
};

const validarUUID = (id, nome = 'ID') => {
  if (!UUID.test(String(id ?? ''))) {
    throw new Error(`${nome} inválido.`);
  }

  return id;
};

function ok(result) {
  if (result.error) {
    console.error('Supabase:', result.error);
    throw new Error(result.error.message || 'Erro no banco de dados.');
  }

  return result.data;
}

function validarImagem(file) {
  if (!file) return;

  if (!EXTENSOES[file.type]) {
    throw new Error('Utilize JPG, PNG ou WebP.');
  }

  if (file.size > 2 * 1024 * 1024) {
    throw new Error('A imagem deve ter no máximo 2 MB.');
  }
}

function normalizarGrade(grade) {
  if (typeof grade === 'string') {
    try {
      grade = JSON.parse(grade);
    } catch {
      grade = [];
    }
  }

  if (!Array.isArray(grade)) return [];

  return grade.map(v => ({
    variacao_id: v.variacao_id || v.id,
    tamanho: v.tamanho,
    quantidade_estoque: Number(v.quantidade_estoque || 0)
  }));
}

/* =====================================================
   AUTENTICAÇÃO
===================================================== */

export async function verificarSessaoAdmin() {
  const { data, error } = await sb.auth.getUser();

  if (error || !data.user) return false;

  const perfil = await sb
    .from('perfis_admin')
    .select('id')
    .eq('id', data.user.id)
    .maybeSingle();

  return !perfil.error && !!perfil.data;
}

export async function loginUsuario(email, senha) {
  const em = texto(email, 120).toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) || !senha) {
    throw new Error('Informe um e-mail e uma senha válidos.');
  }

  const { error } = await sb.auth.signInWithPassword({
    email: em,
    password: senha
  });

  if (error) {
    throw new Error('E-mail ou senha incorretos.');
  }

  return true;
}

export async function loginDona(email, senha) {
  await loginUsuario(email, senha);

  if (!(await verificarSessaoAdmin())) {
    await sb.auth.signOut();
    throw new Error('Esta conta não possui permissão administrativa.');
  }

  return true;
}

export async function cadastrarCliente(d) {
  const nome = texto(d.nome, 80);
  const email = texto(d.email, 120).toLowerCase();

  if (!nome) throw new Error('Informe seu nome.');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('E-mail inválido.');
  }

  if (!d.senha || d.senha.length < 8 || d.senha.length > 72) {
    throw new Error('A senha deve ter entre 8 e 72 caracteres.');
  }

  const { data, error } = await sb.auth.signUp({
    email,
    password: d.senha,
    options: {
      data: { nome },
      emailRedirectTo: location.origin + '/'
    }
  });

  if (error) throw new Error(error.message);

  return {
    user: data.user,
    precisaConfirmarEmail: !data.session
  };
}

export async function logoutUsuario() {
  const { error } = await sb.auth.signOut();

  if (error) throw error;

  return true;
}

export const logoutDona = logoutUsuario;

export const aoMudarSessao = callback =>
  sb.auth.onAuthStateChange((_event, session) => {
    callback(!!session);
  });

/* =====================================================
   CATEGORIAS E SUBCATEGORIAS
===================================================== */

export async function listarCategorias() {
  const categorias = ok(
    await sb
      .from('categorias')
      .select('id,nome')
      .order('nome')
  );

  const subcategorias = ok(
    await sb
      .from('subcategorias')
      .select('id,nome,categoria_id')
      .order('nome')
  );

  return categorias.map(c => ({
    id: c.id,
    nome: c.nome,
    subcategorias: subcategorias
      .filter(s => s.categoria_id === c.id)
      .map(s => ({
        id: s.id,
        nome: s.nome
      }))
  }));
}

/* =====================================================
   CATÁLOGO
   A VIEW vw_catalogo_completo fornece a grade.
===================================================== */

async function buscarCatalogo(admin = false) {
  let query = sb
    .from('vw_catalogo_completo')
    .select('*')
    .order('criado_em', { ascending: false });

  if (!admin) {
    query = query.eq('ativo', true);
  }

  const rows = ok(await query);
  const atributos = rows?.length ? (ok(await sb.from('produto_audiencias').select('produto_id,genero').in('produto_id', rows.map(p => p.id))) || []) : [];

  return (rows || []).map(p => ({
    genero: atributos.find(a => a.produto_id === p.id)?.genero || 'Unissex',
    ...p,
    id: p.id,
    categoria_id: p.categoria_id,
    subcategoria_id: p.subcategoria_id,
    categoria: p.categoria || '',
    subcategoria: p.subcategoria || '',
    preco: Number(p.preco || 0),
    frete_especifico: p.frete_especifico == null
      ? null
      : Number(p.frete_especifico),
    ativo: !!p.ativo,
    grade: normalizarGrade(p.grade)
  }));
}

export async function listarCatalogo() {
  return buscarCatalogo(false);
}

export async function listarCatalogoAdmin() {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  return buscarCatalogo(true);
}

/* =====================================================
   FOTOS
===================================================== */

function caminhoFoto(url) {
  if (!url) return null;

  const prefixo = `/storage/v1/object/public/${BUCKET}/`;

  try {
    const u = new URL(url);

    if (!u.pathname.includes(prefixo)) return null;

    return decodeURIComponent(u.pathname.split(prefixo)[1]);
  } catch {
    return null;
  }
}

async function removerFoto(url) {
  const caminho = caminhoFoto(url);

  if (caminho) {
    const { error } = await sb.storage
      .from(BUCKET)
      .remove([caminho]);

    if (error) console.warn('Não foi possível remover a foto:', error);
  }
}

async function enviarFoto(file) {
  validarImagem(file);

  if (!file) return null;

  const extensao = EXTENSOES[file.type];
  const nome = `${crypto.randomUUID()}.${extensao}`;

  const { error } = await sb.storage
    .from(BUCKET)
    .upload(nome, file, {
      contentType: file.type,
      upsert: false
    });

  if (error) throw error;

  return sb.storage
    .from(BUCKET)
    .getPublicUrl(nome)
    .data.publicUrl;
}

/* =====================================================
   PRODUTOS E VARIAÇÕES
===================================================== */

export async function salvarProduto(d, arquivoFoto = null) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  const nome = texto(d.nome, 120);
  const descricao = texto(d.descricao, 1000);

  if (!nome) throw new Error('Informe o nome do produto.');

  const categoriaId = inteiro(d.categoria_id, 'Categoria', 2147483647);
  const subcategoriaId = d.subcategoria_id
    ? inteiro(d.subcategoria_id, 'Subcategoria', 2147483647)
    : null;

  const preco = numero(d.preco, 'Preço');
  const frete = d.frete_especifico === '' || d.frete_especifico == null
    ? null
    : numero(d.frete_especifico, 'Frete');

  const ativo = d.ativo !== false;

  const variacoes = (d.variacoes || []).map(v => ({
    tamanho: texto(v.tamanho, 20),
    quantidade_estoque: inteiro(
      v.quantidade_estoque,
      'Estoque'
    )
  })).filter(v => v.tamanho);

  if (!variacoes.length) {
    throw new Error('Cadastre pelo menos um tamanho.');
  }

  if (new Set(variacoes.map(v => v.tamanho)).size !== variacoes.length) {
    throw new Error('Não repita tamanhos no mesmo produto.');
  }

  let foto = texto(d.foto_url, 1000);

  if (foto) {
    try {
      const u = new URL(foto);
      if (u.protocol !== 'https:') throw new Error();
    } catch {
      throw new Error('Informe uma URL HTTPS válida para a foto.');
    }
  }

  const fotoNova = arquivoFoto
    ? await enviarFoto(arquivoFoto)
    : null;

  if (fotoNova) foto = fotoNova;

  const dados = {
    nome,
    descricao,
    categoria_id: categoriaId,
    subcategoria_id: subcategoriaId,
    preco,
    frete_especifico: frete,
    foto_url: foto || '',
    ativo
  };

  let produto;

  try {
    if (d.id) {
      validarUUID(d.id, 'Produto');

      produto = ok(
        await sb
          .from('produtos')
          .update(dados)
          .eq('id', d.id)
          .select()
          .single()
      );
    } else {
      produto = ok(
        await sb
          .from('produtos')
          .insert(dados)
          .select()
          .single()
      );
    }

    const existentes = ok(
      await sb
        .from('produto_variacoes')
        .select('id,tamanho')
        .eq('produto_id', produto.id)
    );

    for (const v of variacoes) {
      const anterior = existentes.find(
        x => x.tamanho === v.tamanho
      );

      if (anterior) {
        ok(
          await sb
            .from('produto_variacoes')
            .update({
              quantidade_estoque: v.quantidade_estoque
            })
            .eq('id', anterior.id)
        );
      } else {
        ok(
          await sb
            .from('produto_variacoes')
            .insert({
              produto_id: produto.id,
              tamanho: v.tamanho,
              quantidade_estoque: v.quantidade_estoque
            })
        );
      }
    }

    // Tamanhos removidos ficam com estoque zero para preservar
    // referências históricas em venda_itens.
    for (const anterior of existentes) {
      if (!variacoes.some(v => v.tamanho === anterior.tamanho)) {
        ok(
          await sb
            .from('produto_variacoes')
            .update({ quantidade_estoque: 0 })
            .eq('id', anterior.id)
        );
      }
    }

    if (fotoNova && d.foto_url) {
      await removerFoto(d.foto_url);
    }

    const genero = ['Feminino','Masculino','Unissex'].includes(d.genero) ? d.genero : 'Unissex';
    ok(await sb.from('produto_audiencias').upsert({ produto_id: produto.id, genero }, { onConflict: 'produto_id' }));
    return produto;
  } catch (e) {
    if (fotoNova) await removerFoto(fotoNova);
    throw e;
  }
}

export async function atualizarEstoqueRapido(variacaoId, quantidade) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  validarUUID(variacaoId, 'Variação');

  return ok(
    await sb
      .from('produto_variacoes')
      .update({
        quantidade_estoque: inteiro(quantidade, 'Estoque')
      })
      .eq('id', variacaoId)
      .select()
      .single()
  );
}

export async function excluirProduto(id) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  validarUUID(id, 'Produto');

  const produto = ok(
    await sb
      .from('produtos')
      .select('foto_url')
      .eq('id', id)
      .single()
  );

  // O banco decide se existem referências que impedem a exclusão.
  ok(
    await sb
      .from('produtos')
      .delete()
      .eq('id', id)
  );

  await removerFoto(produto.foto_url);
}

/* =====================================================
   CONFIGURAÇÕES DA LOJA
===================================================== */

export async function carregarConfiguracoesLoja() {
  return ok(
    await sb
      .from('configuracoes_loja')
      .select('*')
      .eq('id', 1)
      .single()
  );
}

export async function salvarConfiguracoesLoja(d) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  const whatsapp = String(d.whatsapp_comercial || '')
    .replace(/\D/g, '');

  if (whatsapp && !/^\d{10,13}$/.test(whatsapp)) {
    throw new Error('WhatsApp inválido.');
  }

  return ok(
    await sb
      .from('configuracoes_loja')
      .update({
        nome_loja: texto(d.nome_loja, 80),
        nome_vendedora: texto(d.nome_vendedora, 60),
        whatsapp_comercial: whatsapp,
        frete_retirada: numero(d.frete_retirada, 'Frete'),
        frete_local: numero(d.frete_local, 'Frete'),
        frete_envio: numero(d.frete_envio, 'Frete'),
        cep_origem: texto(d.cep_origem, 8).replace(/\D/g, ''),
        preco_gasolina: numero(d.preco_gasolina, 'Preço da gasolina'),
        loja_aberta: d.loja_aberta !== false
      })
      .eq('id', 1)
      .select()
      .single()
  );
}

/* =====================================================
   PERFIL DO CLIENTE
===================================================== */

export async function buscarMeuPerfil() {
  const { data: { user }, error } = await sb.auth.getUser();

  if (error || !user) return null;

  return ok(
    await sb
      .from('clientes')
      .select('*')
      .eq('usuario_id', user.id)
      .maybeSingle()
  );
}

export async function atualizarMeuPerfil(d) {
  const { data: { user }, error } = await sb.auth.getUser();

  if (error || !user) {
    throw new Error('Faça login novamente.');
  }

  const dados = {
    nome: texto(d.nome, 80),
    telefone: texto(d.telefone, 20).replace(/\D/g, ''),
    email: texto(d.email, 120).toLowerCase(),
    endereco: texto(d.endereco, 200)
  };

  if (!dados.nome) throw new Error('Informe seu nome.');

  if (dados.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) {
    throw new Error('E-mail inválido.');
  }

  return ok(
    await sb
      .from('clientes')
      .update(dados)
      .eq('usuario_id', user.id)
      .select()
      .single()
  );
}

/* =====================================================
   PEDIDOS DO CLIENTE
===================================================== */

export async function listarMeusPedidos() {
  const clienteId = ok(await sb.rpc('meu_cliente_id'));

  if (!clienteId) return [];

  const vendas = ok(
    await sb
      .from('vendas')
      .select('*,venda_itens(*)')
      .eq('cliente_id', clienteId)
      .order('data_venda', { ascending: false })
  );

  return vendas || [];
}

export async function finalizarPedidoCliente(itens, tipoFrete, pagamento, valorFrete = null) {
  if (!['retirada', 'local', 'envio'].includes(tipoFrete)) {
    throw new Error('Tipo de frete inválido.');
  }

  if (!PAGAMENTOS.includes(pagamento)) {
    throw new Error('Forma de pagamento inválida.');
  }

  const lista = (itens || []).map(i => ({
    variacao_id: validarUUID(i.variacao_id, 'Variação'),
    quantidade: inteiro(i.quantidade, 'Quantidade', 99999)
  }));

  if (!lista.length || lista.some(i => i.quantidade < 1)) {
    throw new Error('Informe itens válidos para o pedido.');
  }

  return ok(
    await sb.rpc('finalizar_pedido_cliente', {
      p_itens: lista,
      p_frete_tipo: tipoFrete,
      p_forma_pagamento: pagamento,
      p_valor_frete: valorFrete == null ? null : numero(valorFrete, 'Frete')
    })
  );
}

export async function cancelarMeuPedido(id) {
  validarUUID(id, 'Pedido');

  return ok(
    await sb.rpc('cancelar_meu_pedido', {
      p_venda_id: id
    })
  );
}

/* =====================================================
   VENDAS ADMINISTRATIVAS
===================================================== */

export async function carregarVendas() {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  const vendas = ok(
    await sb
      .from('vendas')
      .select('*,venda_itens(*)')
      .order('data_venda', { ascending: false })
      .limit(5000)
  );

  return vendas || [];
}

export async function registrarVenda(v) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  if (!PAGAMENTOS.includes(v.forma_pagamento)) {
    throw new Error('Forma de pagamento inválida.');
  }

  if (!STATUS.includes(v.status)) {
    throw new Error('Status inválido.');
  }

  const itens = (v.itens || []).map(i => ({
    variacao_id: validarUUID(i.variacao_id, 'Variação'),
    quantidade: inteiro(i.quantidade, 'Quantidade', 99999)
  }));

  if (!itens.length || itens.some(i => i.quantidade < 1)) {
    throw new Error('Informe ao menos um item válido.');
  }

  return ok(
    await sb.rpc('registrar_venda_e_baixar_estoque', {
      p_cliente_id: v.cliente_id
        ? validarUUID(v.cliente_id, 'Cliente')
        : null,
      p_cliente_nome: texto(v.cliente_nome, 80),
      p_itens: itens,
      p_valor_frete: numero(v.valor_frete, 'Frete'),
      p_forma_pagamento: v.forma_pagamento,
      p_status: v.status
    })
  );
}

export async function atualizarStatusVenda(id, status) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  validarUUID(id, 'Venda');

  if (!STATUS.includes(status)) {
    throw new Error('Status inválido.');
  }

  return ok(
    await sb.rpc('atualizar_status_venda', {
      p_venda_id: id,
      p_status: status
    })
  );
}

export async function excluirVenda(id) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  validarUUID(id, 'Venda');

  return ok(
    await sb
      .from('vendas')
      .delete()
      .eq('id', id)
  );
}

/* =====================================================
   CLIENTES ADMINISTRATIVOS
===================================================== */

export async function carregarClientes() {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  return ok(
    await sb
      .from('clientes')
      .select('*')
      .order('nome')
      .limit(5000)
  );
}


export async function salvarCliente(d) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  const dados = {
    nome: texto(d.nome, 80),
    telefone: texto(d.telefone, 20).replace(/\D/g, ''),
    email: texto(d.email, 120).toLowerCase(),
    endereco: texto(d.endereco, 200),
    observacoes: ''
  };

  if (!dados.nome) throw new Error('Informe o nome.');

  let cliente;

  if (d.id) {
    validarUUID(d.id, 'Cliente');

    cliente = ok(await sb.from('clientes')
      .update(dados)
      .eq('id', d.id)
      .select()
      .single());
  } else {
    cliente = ok(await sb.from('clientes')
      .insert(dados)
      .select()
      .single());
  }

  await salvarObservacoesCliente(
    cliente.id,
    d.observacoes || ''
  );

  return cliente;
}


export async function excluirCliente(id) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  validarUUID(id, 'Cliente');

  return ok(
    await sb
      .from('clientes')
      .delete()
      .eq('id', id)
  );
}

export async function obterObservacoesCliente(id) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  validarUUID(id, 'Cliente');

  return ok(
    await sb.rpc('admin_obter_observacoes', {
      p_cliente_id: id
    })
  ) || '';
}

export async function salvarObservacoesCliente(id, textoObs) {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }

  validarUUID(id, 'Cliente');

  return ok(
    await sb.rpc('admin_definir_observacoes', {
      p_cliente_id: id,
      p_texto: texto(textoObs, 500)
    })
  );
}

/* =====================================================
   MÉTRICAS E RELATÓRIOS
===================================================== */

export function calcularMetricasReais(vendas = [], clientes = []) {
  const agora = Date.now();
  const dia = 86400000;

  const validas = vendas.filter(v =>
    ['Pago', 'Enviado', 'Entregue'].includes(v.status)
  );

  const tempo = v => new Date(v.data_venda).getTime();

  const valor = v => Number(v.valor_total || 0);

  const soma = lista =>
    lista.reduce((total, v) => total + valor(v), 0);

  const ultimos30 = validas.filter(v =>
    agora - tempo(v) <= 30 * dia
  );

  const ultimos7 = validas.filter(v =>
    agora - tempo(v) <= 7 * dia
  );

  const anteriores7 = validas.filter(v =>
    agora - tempo(v) > 7 * dia &&
    agora - tempo(v) <= 14 * dia
  );

  const serie7dias = Array.from({ length: 7 }, (_, i) => {
    const data = new Date();
    data.setHours(0, 0, 0, 0);
    data.setDate(data.getDate() - 6 + i);

    return {
      data,
      total: soma(
        validas.filter(v =>
          new Date(tempo(v)).toDateString() === data.toDateString()
        )
      )
    };
  });

  const faturamentoMensal = Array.from({ length: 6 }, (_, i) => {
    const data = new Date();
    data.setDate(1);
    data.setHours(0, 0, 0, 0);
    data.setMonth(data.getMonth() - 5 + i);

    return {
      data,
      total: soma(
        validas.filter(v => {
          const d = new Date(tempo(v));
          return d.getMonth() === data.getMonth() &&
            d.getFullYear() === data.getFullYear();
        })
      )
    };
  });

  const produtos = {};
  const categorias = {};

  let unidades = 0;

  for (const venda of validas) {
    for (const item of venda.venda_itens || []) {
      const nome = item.produto_nome || 'Produto';
      const categoria = item.categoria_nome || 'Outros';
      const qtd = Number(item.quantidade || 0);

      produtos[nome] = (produtos[nome] || 0) + qtd;
      categorias[categoria] =
        (categorias[categoria] || 0) + Number(item.subtotal || 0);

      if (agora - tempo(venda) <= 30 * dia) {
        unidades += qtd;
      }
    }
  }

  const pagamentos = {};

  for (const venda of validas) {
    pagamentos[venda.forma_pagamento] =
      (pagamentos[venda.forma_pagamento] || 0) + 1;
  }

  const maior = objeto =>
    Object.entries(objeto).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const clientesAtivos = new Set(
    ultimos30.map(v => v.cliente_id || v.cliente_nome)
  );

  return {
    vendas30: ultimos30.length,
    faturamento30: soma(ultimos30),
    produtosVendidos30: unidades,
    clientesAtivos30: clientesAtivos.size,

    pedidosPendentes: vendas.filter(
      v => v.status === 'Pendente'
    ).length,

    totalClientes: clientes.length,

    ticketMedio: validas.length
      ? soma(validas) / validas.length
      : 0,

    metodoPreferido: maior(pagamentos),
    produtoCampeao: maior(produtos),

    crescimentoSemanalPct: soma(anteriores7) > 0
      ? ((soma(ultimos7) - soma(anteriores7)) /
          soma(anteriores7)) * 100
      : null,

    serie7dias,
    faturamentoMensal,

    porCategoria: Object.entries(categorias).map(
      ([categoria, total]) => ({ categoria, total })
    )
  };
}


/* =====================================================
   NOTIFICAÇÕES DA LOJA
===================================================== */
async function obterAdminAtual() {
  if (!(await verificarSessaoAdmin())) {
    throw new Error('Acesso administrativo não autorizado.');
  }
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user) throw new Error('Faça login novamente.');
  return data.user.id;
}

export async function listarNotificacoes(limite = 40) {
  const adminId = await obterAdminAtual();
  const quantidade = Math.max(1, Math.min(Number(limite) || 40, 100));
  return ok(await sb
    .from('notificacoes')
    .select('id,tipo,titulo,mensagem,referencia_id,lida,created_at')
    .eq('admin_id', adminId)
    .order('created_at', { ascending: false })
    .limit(quantidade)) || [];
}

export async function marcarNotificacaoLida(id) {
  const adminId = await obterAdminAtual();
  validarUUID(id, 'Notificação');
  return ok(await sb
    .from('notificacoes')
    .update({ lida: true })
    .eq('id', id)
    .eq('admin_id', adminId)
    .select('id')
    .single());
}

export async function marcarTodasNotificacoesLidas() {
  const adminId = await obterAdminAtual();
  return ok(await sb
    .from('notificacoes')
    .update({ lida: true })
    .eq('admin_id', adminId)
    .eq('lida', false)
    .select('id')) || [];
}
