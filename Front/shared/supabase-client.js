/* VendoMais — integração com Supabase (módulo ES, JS puro).
   Usa SOMENTE a chave publicável (anon). Nunca coloque a service_role aqui.
   A segurança real está no banco (RLS); este arquivo apenas valida antes de enviar. */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js'; // config.js está no .gitignore

/* ---------- cliente seguro ---------- */
function checarChave(k) {
  if (typeof k !== 'string' || !k) throw new Error('Configure SUPABASE_ANON_KEY em config.js.');
  if (k.startsWith('sb_secret_')) throw new Error('Chave secreta detectada. Use apenas a chave publicável (anon).');
  if (k.split('.').length === 3) { // JWT legado
    try { if (JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role') throw 0; }
    catch (e) { if (e === 0) throw new Error('A chave service_role NUNCA pode ser usada no navegador.'); }
  }
}
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL || '')) throw new Error('SUPABASE_URL inválida em config.js.');
checarChave(SUPABASE_ANON_KEY);
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

/* ---------- utilitários e validação ---------- */
const CATEGORIAS = ['Roupas', 'Calçados', 'Acessórios', 'Outros'];
const SUBCATEGORIAS = ['Geral', 'Camisetas & Blusas', 'Calças & Alfaiataria', 'Vestidos & Conjuntos', 'Casacos & Jaquetas', 'Moda Íntima & Praia'];
const TAMANHOS = ['PP', 'P', 'M', 'G', 'GG', 'G1', 'Único', '34', '36', '38', '40', '42', '44'];
const PAGAMENTOS = ['Pix', 'Cartão', 'Dinheiro', 'Outro'];
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const BUCKET = 'catalogo-fotos';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const texto = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
function dinheiro(v, max, rotulo) {
  const n = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`${rotulo} inválido.`);
  return Math.round(n * 100) / 100;
}
function inteiro(v, max, rotulo) {
  const n = dinheiro(v, max, rotulo);
  if (!Number.isInteger(n)) throw new Error(`${rotulo} deve ser inteiro.`);
  return n;
}
const digitos = (v, max) => String(v ?? '').replace(/\D/g, '').slice(0, max);
const uuid = (v, rotulo) => { if (!UUID.test(String(v))) throw new Error(`${rotulo} inválido.`); return v; };

/** Aceita só https público (bloqueia localhost/IPs privados). Use antes de renderizar <img src>. */
export function urlImagemSegura(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|169\.254\.|\[)/i.test(x.hostname);
  } catch { return false; }
}
function ok({ data, error }) {
  if (error) { console.error(error); throw new Error(error.message || 'Erro ao falar com o servidor.'); }
  return data;
}

/* ---------- autenticação da dona ---------- */
export async function verificarSessaoAdmin() {
  const { data: { user }, error } = await sb.auth.getUser(); // valida o token no servidor
  if (error || !user) return false;
  const { data, error: e2 } = await sb.from('perfis_admin').select('id').eq('id', user.id).maybeSingle();
  return !e2 && !!data;
}
export async function loginDona(email, password) {
  const em = texto(email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) || !password) throw new Error('Informe e-mail e senha.');
  const { error } = await sb.auth.signInWithPassword({ email: em, password });
  if (error) throw new Error('E-mail ou senha incorretos.');
  if (!(await verificarSessaoAdmin())) { await sb.auth.signOut(); throw new Error('Esta conta não tem permissão de administradora.'); }
  return true;
}
export async function logoutDona() { ok({ data: null, error: (await sb.auth.signOut()).error }); }
export const aoMudarSessao = cb => sb.auth.onAuthStateChange((_e, s) => cb(!!s));

/* ---------- catálogo ---------- */
const COLS_PROD = 'id,nome,descricao,categoria,subcategoria,tamanhos,preco,frete_especifico,quantidade_estoque,foto_url,ativo,criado_em';
export async function carregarProdutosPublicos() {
  return ok(await sb.from('produtos').select(COLS_PROD).eq('ativo', true).order('criado_em', { ascending: false }));
}
/** Para a dona: inclui inativos/esgotados (RLS garante que visitante não vê). */
export async function carregarProdutosAdmin() {
  return ok(await sb.from('produtos').select(COLS_PROD).order('criado_em', { ascending: false }));
}
function caminhoDaFoto(url) {
  const m = String(url || '').match(new RegExp(`/storage/v1/object/public/${BUCKET}/([^/?#]+)$`));
  return m ? m[1] : null;
}
async function removerFoto(url) { const p = caminhoDaFoto(url); if (p) await sb.storage.from(BUCKET).remove([p]).catch(() => {}); }

/** dados: {id?, nome, descricao, categoria, subcategoria, tamanhos[], preco, frete_especifico?, quantidade_estoque, foto_url?, ativo} */
export async function salvarProduto(d, arquivoFoto) {
  const p = {
    nome: texto(d.nome, 120), descricao: texto(d.descricao, 1000),
    categoria: d.categoria, subcategoria: d.categoria === 'Roupas' ? (d.subcategoria || 'Geral') : 'Geral',
    tamanhos: (Array.isArray(d.tamanhos) ? d.tamanhos : []).filter(t => TAMANHOS.includes(t)),
    preco: dinheiro(d.preco, 100000, 'Preço'),
    frete_especifico: d.frete_especifico === '' || d.frete_especifico == null ? null : dinheiro(d.frete_especifico, 10000, 'Frete'),
    quantidade_estoque: inteiro(d.quantidade_estoque ?? 0, 100000, 'Estoque'),
    ativo: d.ativo !== false,
    foto_url: d.foto_url ? texto(d.foto_url, 500) : ''
  };
  if (!p.nome) throw new Error('Informe o nome da peça.');
  if (!CATEGORIAS.includes(p.categoria)) throw new Error('Categoria inválida.');
  if (!SUBCATEGORIAS.includes(p.subcategoria)) throw new Error('Subcategoria inválida.');
  if (p.foto_url && !urlImagemSegura(p.foto_url)) throw new Error('Link de foto inválido: use https:// público.');

  let enviada = null;
  if (arquivoFoto) {
    const ext = MIME_EXT[arquivoFoto.type];
    if (!ext) throw new Error('Foto deve ser JPG, PNG ou WebP.');
    if (arquivoFoto.size > 2 * 1024 * 1024) throw new Error('Foto deve ter até 2 MB.');
    enviada = `${crypto.randomUUID()}.${ext}`; // nome gerado: nunca usa o nome do arquivo do usuário
    ok({ data: null, error: (await sb.storage.from(BUCKET).upload(enviada, arquivoFoto, { contentType: arquivoFoto.type, upsert: false })).error });
    p.foto_url = sb.storage.from(BUCKET).getPublicUrl(enviada).data.publicUrl;
  }
  try {
    if (d.id) {
      uuid(d.id, 'Produto');
      const { data: antes } = await sb.from('produtos').select('foto_url').eq('id', d.id).maybeSingle();
      const row = ok(await sb.from('produtos').update(p).eq('id', d.id).select(COLS_PROD).single());
      if (enviada && antes && antes.foto_url !== row.foto_url) await removerFoto(antes.foto_url);
      return row;
    }
    return ok(await sb.from('produtos').insert(p).select(COLS_PROD).single());
  } catch (e) {
    if (enviada) await sb.storage.from(BUCKET).remove([enviada]).catch(() => {}); // evita foto órfã
    throw e;
  }
}
export async function atualizarEstoqueRapido(produtoId, novaQuantidade) {
  uuid(produtoId, 'Produto');
  const q = inteiro(novaQuantidade, 100000, 'Quantidade');
  return ok(await sb.from('produtos').update({ quantidade_estoque: q }).eq('id', produtoId).select('id,quantidade_estoque').single());
}
export async function excluirProduto(produtoId) {
  uuid(produtoId, 'Produto');
  const { data } = await sb.from('produtos').select('foto_url').eq('id', produtoId).maybeSingle();
  ok(await sb.from('produtos').delete().eq('id', produtoId));
  if (data) await removerFoto(data.foto_url);
}

/* ---------- configurações da loja ---------- */
export async function carregarConfiguracoesLoja() {
  return ok(await sb.from('configuracoes_loja')
    .select('nome_loja,nome_vendedora,whatsapp_comercial,frete_retirada,frete_local,frete_envio').eq('id', 1).single());
}
export async function salvarConfiguracoesLoja(d) {
  const zap = digitos(d.whatsapp_comercial, 13);
  if (zap && !/^\d{10,13}$/.test(zap)) throw new Error('WhatsApp inválido (use DDI+DDD+número, só dígitos).');
  const novo = {
    nome_loja: texto(d.nome_loja, 80) || 'VendoMais', nome_vendedora: texto(d.nome_vendedora, 60) || 'Ana', whatsapp_comercial: zap,
    frete_retirada: dinheiro(d.frete_retirada ?? 0, 10000, 'Frete de retirada'),
    frete_local: dinheiro(d.frete_local ?? 0, 10000, 'Frete local'),
    frete_envio: dinheiro(d.frete_envio ?? 0, 10000, 'Frete de envio')
  };
  return ok(await sb.from('configuracoes_loja').update(novo).eq('id', 1).select().single());
}

/* ---------- vendas ---------- */
export async function carregarVendas({ dias = 0 } = {}) {
  let q = sb.from('vendas').select('*').order('data_venda', { ascending: false }).limit(5000);
  if (dias > 0) q = q.gte('data_venda', new Date(Date.now() - dias * 864e5).toISOString());
  return ok(await q);
}
/** dadosVenda: {cliente_id?, cliente_nome, itens:[{produto_id,tamanho,quantidade}], valor_frete, forma_pagamento}
    Preços e totais são calculados NO BANCO; o navegador não consegue alterá-los. */
export async function registrarVenda(v) {
  if (!PAGAMENTOS.includes(v.forma_pagamento)) throw new Error('Forma de pagamento inválida.');
  const itens = (Array.isArray(v.itens) ? v.itens : []).map(i => ({
    produto_id: uuid(i.produto_id, 'Produto'), tamanho: texto(i.tamanho, 6), quantidade: inteiro(i.quantidade, 99999, 'Quantidade')
  }));
  if (!itens.length || itens.some(i => i.quantidade < 1)) throw new Error('Informe ao menos um item com quantidade maior que zero.');
  return ok(await sb.rpc('registrar_venda_e_baixar_estoque', {
    p_cliente_id: v.cliente_id ? uuid(v.cliente_id, 'Cliente') : null,
    p_cliente_nome: texto(v.cliente_nome, 80), p_itens: itens,
    p_valor_frete: dinheiro(v.valor_frete ?? 0, 10000, 'Frete'), p_forma_pagamento: v.forma_pagamento
  })); // retorna o id da venda
}
/** Atenção: excluir uma venda NÃO devolve o estoque automaticamente. */
export async function excluirVenda(vendaId) { uuid(vendaId, 'Venda'); ok(await sb.from('vendas').delete().eq('id', vendaId)); }

/* ---------- clientes ---------- */
export async function carregarClientes() {
  return ok(await sb.from('clientes').select('*').order('nome', { ascending: true }).limit(5000));
}
export async function salvarCliente(d) {
  const tel = digitos(d.telefone, 13);
  if (tel && (tel.length < 10 || tel.length > 13)) throw new Error('Telefone inválido.');
  const email = texto(d.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('E-mail inválido.');
  const c = { nome: texto(d.nome, 80), telefone: tel, email, endereco: texto(d.endereco, 200), observacoes: texto(d.observacoes, 500) };
  if (!c.nome) throw new Error('Informe o nome do cliente.');
  return d.id
    ? ok(await sb.from('clientes').update(c).eq('id', uuid(d.id, 'Cliente')).select().single())
    : ok(await sb.from('clientes').insert(c).select().single());
}
export async function excluirCliente(id) { uuid(id, 'Cliente'); ok(await sb.from('clientes').delete().eq('id', id)); }

/* ---------- métricas (calculadas só com registros reais) ---------- */
export function calcularMetricasReais(vendas = [], clientes = []) {
  const agora = Date.now(), dia = 864e5, t = v => new Date(v.data_venda).getTime();
  const num = v => Number(v.valor_total) || 0, soma = a => a.reduce((s, v) => s + num(v), 0);
  const v30 = vendas.filter(v => agora - t(v) <= 30 * dia);
  const topo = m => Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const pagamentos = {}, produtos = {}, porCategoria = Object.fromEntries(CATEGORIAS.map(c => [c, 0]));
  let unidades = 0;
  vendas.forEach(v => {
    pagamentos[v.forma_pagamento] = (pagamentos[v.forma_pagamento] || 0) + 1;
    (Array.isArray(v.itens_json) ? v.itens_json : []).forEach(i => { produtos[i.nome] = (produtos[i.nome] || 0) + (Number(i.quantidade) || 0); });
  });
  v30.forEach(v => {
    const itens = Array.isArray(v.itens_json) ? v.itens_json : [];
    if (itens.length) itens.forEach(i => { if (i.categoria in porCategoria) porCategoria[i.categoria] += Number(i.subtotal) || 0; unidades += Number(i.quantidade) || 0; });
    else if (v.categoria_principal in porCategoria) porCategoria[v.categoria_principal] += Number(v.valor_produtos) || 0;
  });

  const semAtual = soma(vendas.filter(v => agora - t(v) <= 7 * dia));
  const semAnterior = soma(vendas.filter(v => agora - t(v) > 7 * dia && agora - t(v) <= 14 * dia));
  const serie7dias = [...Array(7)].map((_, i) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 6 + i);
    return { data: d, total: soma(vendas.filter(v => new Date(t(v)).toDateString() === d.toDateString())) };
  });
  const meses = [...Array(6)].map((_, i) => {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - 5 + i);
    return { data: d, total: soma(vendas.filter(v => { const x = new Date(t(v)); return x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear(); })) };
  });
  const nomes = new Set(v30.map(v => v.cliente_id || v.cliente_nome.toLowerCase()));
  return {
    vendas30: v30.length, faturamento30: soma(v30), produtosVendidos30: unidades, clientesAtivos30: nomes.size,
    totalClientes: clientes.length,
    ticketMedio: vendas.length ? soma(vendas) / vendas.length : 0,
    metodoPreferido: topo(pagamentos), produtoCampeao: topo(produtos),
    crescimentoSemanalPct: semAnterior > 0 ? ((semAtual - semAnterior) / semAnterior) * 100 : null, // null = sem base de comparação
    serie7dias, faturamentoMensal: meses,
    porCategoria: CATEGORIAS.map(c => ({ categoria: c, total: porCategoria[c] }))
  };
}
