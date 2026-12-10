/* VendoMais v2 — front-end ligado ao Supabase (módulo ES).
   Sem innerHTML: todo texto entra via DOM/textContent. Preços, frete e estoque são decididos pelo banco;
   o navegador só exibe e envia escolhas (item + quantidade + tipo de frete). */
const $ = s => document.querySelector(s);
let api;
try { api = await import('../shared/supabase-client.js'); }
catch (e) {
  console.error(e);
  $('#main').textContent = 'Erro ao iniciar: ' + (e.message || e);
  $('#main').style.opacity = 1;
  throw e;
}
const { sb, listarCatalogo, listarCatalogoAdmin, listarCategorias, carregarConfiguracoesLoja, salvarConfiguracoesLoja, buscarMeuPerfil, atualizarMeuPerfil,
  listarMeusPedidos, finalizarPedidoCliente, cancelarMeuPedido, verificarSessaoAdmin, logoutUsuario, salvarProduto, atualizarEstoqueRapido, excluirProduto,
  carregarVendas, registrarVenda, atualizarStatusVenda, excluirVenda, carregarClientes, salvarCliente, excluirCliente, obterObservacoesCliente, calcularMetricasReais,
  listarNotificacoes, marcarNotificacaoLida, marcarTodasNotificacoesLidas } = api;

const PAGES = [['dashboard', 'Dashboard', '⌂'], ['catalogo', 'Catálogo & Loja', '❖'], ['vendas', 'Vendas', '¤'], ['estoque', 'Estoque', '▤'], ['clientes', 'Clientes', '☺'], ['relatorios', 'Relatórios', '▥'], ['config', 'Configurações', '⚙'], ['suporte', 'Suporte', '?']];
const FRETES = [['retirada', 'Retirada na loja'], ['local', 'Entrega local'], ['envio', 'Envio (Correios)']];
const PAGS = ['Pix', 'Cartão', 'Dinheiro'];
const COR = ['#5B21B6', '#F59E0B', '#3B82F6', '#14B8A6', '#EF4444', '#10B981'];

const URL_LOGIN = '/Login/login.html?next=/';
const URL_PRIVACIDADE = '/Privacidade/privacidade.html';

/* ---------- utilitários ---------- */
function h(t, a = {}, ...c) {
  const e = document.createElement(t);
  for (const k in a) { const v = a[k]; if (v === false || v == null) continue; if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  c.flat(9).forEach(x => { if (x === false || x == null) return; e.append(x.nodeType ? x : document.createTextNode(String(x))); }); return e;
}
const brl = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const txt = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const r2 = n => Math.round(n * 100) / 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3200); }
async function act(fn, ok) { try { await fn(); if (ok) toast(ok); return true; } catch (e) { toast(e.message || 'Erro inesperado.'); return false; } }

/* ---------- estado ---------- */
let CFG = {}, CATS = [], PRODS = [], VENDAS = [], CLIS = [], PERFIL = null, PEDIDOS = [], NOTIFS = [];
let canalNotificacoes = null;
let sessao = { logada: false, admin: false }, modoDona = false;
let view = 'catalogo', cat = 'Todos', sub = 'Todas', q = '', cart = [], freteTipo = 'retirada', ped = { end: '', cep: '', pag: 'Pix' }, ultimo = null, fPag = 'Todos', fDias = 30, generoFiltro = 'Todos', freteDistanciaKm = null, freteValorEstimado = null, geocodeCache = {};
const V = {};
const rePub = async () => { [CFG, CATS, PRODS] = await Promise.all([carregarConfiguracoesLoja(), listarCategorias(), sessao.admin ? listarCatalogoAdmin() : listarCatalogo()]); };
const reAdm = async () => { [VENDAS, CLIS] = await Promise.all([carregarVendas(), carregarClientes()]); };

const reConta = async () => { PERFIL = await buscarMeuPerfil(); PEDIDOS = PERFIL ? await listarMeusPedidos() : []; };

/* ---------- notificações administrativas ---------- */
const dataHoraNotif = d => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
function renderNotificacoes() {
  const painel = $('#notifPanel');
  const sino = $('#bellIcon');
  if (!painel || !sino) return;
  const naoLidas = NOTIFS.filter(n => !n.lida).length;
  const contador = $('#bellCount');
  contador.textContent = naoLidas > 99 ? '99+' : String(naoLidas);
  contador.hidden = naoLidas === 0;

  const pendentes = VENDAS.filter(v => v.status === 'Pendente').length;
  const estoqueBaixo = PRODS.reduce((total, p) =>
    total + p.grade.filter(v => Number(v.quantidade_estoque) <= 2).length, 0);

  const topo = h('div', { class: 'notif-head' },
    h('div', {}, h('b', {}, 'Notificações'), h('small', {}, naoLidas ? naoLidas + ' não lida(s)' : 'Tudo em dia')),
    h('button', { class: 'lk', type: 'button', disabled: !naoLidas, onclick: () => act(async () => {
      await marcarTodasNotificacoesLidas();
      NOTIFS = await listarNotificacoes();
      renderNotificacoes();
    }, 'Notificações marcadas como lidas.') }, 'Marcar todas como lidas')
  );
  const resumo = h('div', { class: 'notif-summary' },
    h('span', { class: CFG.loja_aberta === false ? 'store-closed' : 'store-open' },
      CFG.loja_aberta === false ? '● Loja fechada para pedidos' : '● Loja aberta para pedidos'),
    h('span', {}, '◷ ', pendentes + ' pedido(s) pendente(s)'),
    h('span', {}, '▤ ', estoqueBaixo + ' tamanho(s) com estoque baixo')
  );
  const lista = NOTIFS.length
    ? h('div', { class: 'notif-list' }, NOTIFS.map(n => h('article', { class: 'notif-item' + (n.lida ? '' : ' unread') },
        h('button', { class: 'notif-open', type: 'button', onclick: () => act(async () => {
          if (!n.lida) await marcarNotificacaoLida(n.id);
          if (n.referencia_id) { view = 'vendas'; }
          NOTIFS = await listarNotificacoes();
          renderNotificacoes();
          if (n.referencia_id) go('vendas');
        }) },
          h('span', { class: 'notif-dot', 'aria-hidden': 'true' }),
          h('span', { class: 'notif-copy' },
            h('b', {}, n.titulo),
            h('span', {}, n.mensagem),
            h('small', {}, dataHoraNotif(n.created_at))
          )
        )
      )))
    : h('div', { class: 'notif-empty' }, h('span', { 'aria-hidden': 'true' }, '✓'), h('b', {}, 'Nenhuma notificação'), h('span', {}, 'Quando houver novidades, elas aparecerão aqui.'));
  painel.replaceChildren(topo, resumo, lista);
}
async function atualizarNotificacoes(avisar = false, tituloNovo = '') {
  if (!sessao.admin) return;
  try {
    NOTIFS = await listarNotificacoes();
    renderNotificacoes();
    if (avisar && tituloNovo) toast(tituloNovo);
  } catch (e) { console.warn('Notificações:', e); }
}
async function iniciarRealtimeNotificacoes() {
  if (!sessao.admin || canalNotificacoes) return;
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return;
  canalNotificacoes = sb.channel('vendo-mais-notificacoes-' + user.id)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'notificacoes',
      filter: 'admin_id=eq.' + user.id
    }, payload => atualizarNotificacoes(true, payload.new?.titulo || 'Nova notificação'))
    .subscribe();
}

const findVar = vid => { for (const p of PRODS) for (const v of p.grade) if (v.variacao_id === vid) return { p, v }; };

/* ---------- modal / formulário ---------- */
function modal(title, body, actions) {
  const o = h('div', { class: 'ov', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'md card' }, h('h2', {}, title), body, h('div', { class: 'row end' }, actions(() => o.remove()))));
  document.body.append(o); o.querySelector('input,select,textarea,button')?.focus(); return o;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') [...document.querySelectorAll('.ov')].pop()?.remove(); });
function form(title, fields, onSave, okLabel = 'Salvar') {
  const els = {};
  const body = h('div', {}, fields.map(f => {
    let i;
    if (f.type === 'select') { i = h('select', {}, f.opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v }, l); })); }
    else if (f.type === 'textarea') i = h('textarea', { rows: 3, maxlength: f.max || 400 });
    else if (f.type === 'file') {
      i = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' }); i.file = null; i.get = () => i.file;
      i.addEventListener('change', () => { const fl = i.files[0]; i.file = null; if (!fl) return;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(fl.type) || fl.size > 2 * 1024 * 1024) { i.value = ''; return toast('Use JPG, PNG ou WebP de até 2 MB.'); } i.file = fl; });
    } else i = h('input', { type: f.type || 'text', maxlength: f.max || 80, inputmode: f.mode, autocomplete: 'off' });
    if (f.val != null && f.type !== 'file') i.value = f.val;
    els[f.k] = i; return h('label', { class: 'f' }, f.label, i);
  }));
  modal(title, body, close => [h('button', { class: 'btn ghost', onclick: close }, 'Cancelar'),
    h('button', { class: 'btn', onclick: async () => { const v = {}; for (const k in els) v[k] = els[k].get ? els[k].get() : els[k].value; if (await onSave(v) !== false) close(); } }, okLabel)]);
}
const confirmBox = (msg, fn) => modal('Confirmar', h('p', {}, msg), c => [h('button', { class: 'btn ghost', onclick: c }, 'Cancelar'), h('button', { class: 'btn', onclick: async () => { c(); await fn(); } }, 'Confirmar')]);

/* ---------- gráficos SVG ---------- */
const NS = 'http://www.w3.org/2000/svg';
function sv(t, a = {}, ...c) { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); c.forEach(x => e.append(x.nodeType ? x : document.createTextNode(String(x)))); return e; }
function lineChart(vals, labels) {
  const W = 520, H = 200, P = 28, m = Math.max(...vals, 1), n = vals.length, pt = vals.map((v, i) => [P + i * (W - 2 * P) / (n - 1), H - P - (v / m) * (H - 2 * P)]);
  let d = 'M' + pt[0].join(' '); for (let i = 1; i < n; i++) { const mx = (pt[i - 1][0] + pt[i][0]) / 2; d += ` C${mx} ${pt[i - 1][1]},${mx} ${pt[i][1]},${pt[i][0]} ${pt[i][1]}`; }
  return sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Vendas dos últimos 7 dias' },
    sv('path', { d: d + ` L${pt[n - 1][0]} ${H - P} L${pt[0][0]} ${H - P}Z`, fill: '#5B21B6', 'fill-opacity': '.1' }), sv('path', { d, fill: 'none', stroke: '#5B21B6', 'stroke-width': 3, 'stroke-linecap': 'round' }),
    ...pt.map(p => sv('circle', { cx: p[0], cy: p[1], r: 4, fill: '#fff', stroke: '#5B21B6', 'stroke-width': 2 })), ...pt.map((p, i) => sv('text', { x: p[0], y: H - 8, 'text-anchor': 'middle', 'font-size': 12, fill: '#6B7280' }, labels[i])));
}
function donut(data) {
  const tot = data.reduce((a, b) => a + b[1], 0), R = 70, C = 2 * Math.PI * R; let off = 0;
  return sv('svg', { viewBox: '0 0 200 200', width: 180, role: 'img', 'aria-label': 'Vendas por categoria' }, sv('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: '#F3F4F6', 'stroke-width': 26 }),
    ...data.map((d, i) => [d, i]).filter(([d]) => d[1] > 0).map(([d, i]) => { const l = d[1] / tot * C, c = sv('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: COR[i % COR.length], 'stroke-width': 26, 'stroke-dasharray': `${l} ${C - l}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 100 100)' }); off += l; return c; }));
}
function bars(vals, labels) {
  const W = 560, H = 240, P = 30, m = Math.max(...vals, 1), bw = (W - 2 * P) / vals.length;
  return sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Faturamento mensal' }, ...vals.flatMap((v, i) => { const bh = (v / m) * (H - 2 * P - 14), x = P + i * bw + bw * .2;
    return [sv('rect', { x, y: H - P - bh, width: bw * .6, height: bh, rx: 6, fill: '#5B21B6' }), sv('text', { x: x + bw * .3, y: H - 10, 'text-anchor': 'middle', 'font-size': 12, fill: '#6B7280' }, labels[i]), sv('text', { x: x + bw * .3, y: H - P - bh - 5, 'text-anchor': 'middle', 'font-size': 11, fill: '#111827' }, v ? Math.round(v) : '')]; }));
}

/* ---------- helpers de tela ---------- */
const match = (...s) => !q || s.join(' ').toLowerCase().includes(q.toLowerCase());
const empty = m => h('div', { class: 'empty card' }, m);
const table = (heads, rows, msg) => rows.length ? h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c))))))) : empty(msg);
const head = (t, s, ...btn) => h('div', { class: 'ph' }, h('div', {}, h('h1', {}, t), s && h('p', { class: 'mu' }, s)), h('div', { class: 'row' }, btn));
const thumb = p => p.foto_url ? h('img', { class: 'thumb', src: p.foto_url, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb', 'aria-hidden': 'true' }, '▫');
const itensTxt = v => (v.venda_itens || []).map(i => `${i.quantidade}x ${i.produto_nome}`).join(', ') || '—';
const badge = s => h('span', { class: 'bd' + (['Pago', 'Entregue'].includes(s) ? ' ok' : s === 'Pendente' ? ' wa' : '') }, s);
const dataBR = d => new Date(d).toLocaleDateString('pt-BR');
const chips = (arr, cur, fn) => h('div', { class: 'chips' }, arr.map(([l, v]) => h('button', { class: 'chip' + (v === cur ? ' on' : ''), onclick: () => fn(v) }, l)));

/* ---------- navegação e sessão ---------- */
function go(p) { view = p; $('#sb').classList.remove('open'); render(); }
function render() {
  const pages = modoDona ? PAGES : [PAGES[1], ...(sessao.logada ? [['conta', 'Minha conta', '☺']] : [])];
  if (!pages.some(p => p[0] === view)) view = 'catalogo';
  $('#nav').replaceChildren(...pages.map(p => h('button', { class: 'ni' + (p[0] === view ? ' on' : ''), onclick: () => go(p[0]), 'aria-current': p[0] === view ? 'page' : false }, h('span', { 'aria-hidden': 'true' }, p[2]), p[1])));

  const m = $('#modeBtn');
  if (!sessao.logada) {
    m.hidden = false;
    m.textContent = 'Fazer login';
    $('#hello').textContent = 'Visitante';
    $('#av2').textContent = '?';
    $('#av2').classList.remove('on');
    $('#av').hidden = true;
    $('#bellIcon').hidden = true;
    $('#acc').textContent = 'Entrar ou criar conta';
    $('#out').hidden = true;
  } else {
    m.hidden = !sessao.admin;
    m.textContent = modoDona ? 'Modo Cliente / Catálogo' : 'Modo Dona / Painel';
    const nome = sessao.admin ? (CFG.nome_vendedora || 'Dona') : (PERFIL ? PERFIL.nome.split(' ')[0] : 'Cliente');
    $('#hello').textContent = 'Olá, ' + nome + '!';
    const iniciais = nome.slice(0, 2).toUpperCase();
    $('#av').textContent = $('#av2').textContent = iniciais;
    $('#av').hidden = false;
    $('#av2').classList.add('on');
    $('#bellIcon').hidden = !sessao.admin;
    $('#acc').textContent = 'Minha conta ˅';
    $('#out').hidden = false;
  }

  renderNotificacoes();
  const mn = $('#main'); mn.classList.remove('in'); mn.replaceChildren(V[view]()); void mn.offsetWidth; mn.classList.add('in'); drawCart();
}
async function trocarModo() {
  if (!sessao.logada) { location.href = URL_LOGIN; return; }
  modoDona = !modoDona; view = modoDona ? 'dashboard' : 'catalogo'; render();
}
$('#modeBtn').onclick = trocarModo;
$('#acc').onclick = () => { if (!sessao.logada) location.href = URL_LOGIN; else go(modoDona ? 'config' : 'conta'); };
$('#out').onclick = async () => { await act(logoutUsuario); sessionStorage.removeItem('vm_cart'); location.reload(); };
$('#burger').onclick = () => $('#sb').classList.toggle('open');
const sinoNotif = $('#bellIcon');
const painelNotif = $('#notifPanel');

if (sinoNotif && painelNotif) {
  sinoNotif.addEventListener('click', async e => {
    e.stopPropagation();
    const abrir = painelNotif.hidden;
    painelNotif.hidden = !abrir;
    sinoNotif.setAttribute('aria-expanded', String(abrir));
    if (abrir) {
      painelNotif.replaceChildren(h('div', { class: 'notif-loading' }, 'Carregando notificações...'));
      await atualizarNotificacoes();
      // Mantém a aba aberta mesmo se a consulta retornar vazia ou demorar.
      painelNotif.hidden = false;
    }
  });

  painelNotif.addEventListener('click', e => e.stopPropagation());

  document.addEventListener('click', e => {
    if (!e.target.closest('#bellIcon') && !e.target.closest('#notifPanel')) {
      painelNotif.hidden = true;
      sinoNotif.setAttribute('aria-expanded', 'false');
    }
  });
} else {
  console.warn('Central de notificações indisponível nesta página; catálogo continuará funcionando.');
}
$('#cartBtn').onclick = () => $('#cart').classList.add('open');
$('#q').addEventListener('input', e => { q = txt(e.target.value, 60); if (!['catalogo', 'vendas', 'estoque', 'clientes'].includes(view)) view = 'catalogo'; render(); });

/* ---------- Catálogo ---------- */
const freteDe = (tipo, p) => { const base = Number(CFG['frete_' + tipo] ?? 0); return tipo === 'retirada' ? base : Number(p.frete_especifico ?? base); };
function linkContatoWhatsApp(){const w=String(CFG.whatsapp_comercial||'').replace(/\D/g,'');if(!/^\d{10,13}$/.test(w))return null;const msg='Olá, '+(CFG.nome_vendedora||'')+'! Vim pelo catálogo '+(CFG.nome_loja||'VendoMais')+' e gostaria de tirar uma dúvida.';return h('a',{class:'btn wa',href:'https://wa.me/'+w+'?text='+encodeURIComponent(msg),target:'_blank',rel:'noopener noreferrer',style:'text-decoration:none;width:auto'},'Falar com a vendedora ↗');}
async function coordsCep(cep){const n=String(cep||'').replace(/\D/g,'');if(!/^\d{8}$/.test(n))throw Error('Informe um CEP válido.');if(geocodeCache[n])return geocodeCache[n];let c=null;try{const r=await fetch('https://brasilapi.com.br/api/cep/v2/'+n);if(r.ok){const d=await r.json(),lat=Number(d.location?.coordinates?.latitude),lon=Number(d.location?.coordinates?.longitude);if(Number.isFinite(lat)&&Number.isFinite(lon)&&(lat||lon))c={lat,lon};}}catch{}if(!c){const u='https://nominatim.openstreetmap.org/search?'+new URLSearchParams({postalcode:n,country:'Brazil',format:'jsonv2',limit:'1'}),r=await fetch(u),a=r.ok?await r.json():[];if(a[0])c={lat:+a[0].lat,lon:+a[0].lon};}if(!c)throw Error('CEP não localizado.');return geocodeCache[n]=c;}
async function calcularFreteCep(cep){const origem=String(CFG.cep_origem||'').replace(/\D/g,''),gas=Number(CFG.preco_gasolina||0);if(!/^\d{8}$/.test(origem))throw Error('Cadastre o CEP da loja nas configurações.');if(!(gas>0))throw Error('Cadastre o preço da gasolina nas configurações.');const[a,b]=await Promise.all([coordsCep(origem),coordsCep(cep)]);const rota=await fetch('https://router.project-osrm.org/route/v1/driving/'+a.lon+','+a.lat+';'+b.lon+','+b.lat+'?overview=false');if(!rota.ok)throw Error('Serviço de distância indisponível. Tente novamente.');const dados=await rota.json();if(!dados.routes?.[0])throw Error('Não foi possível traçar rota entre os CEPs.');const km=Math.round(dados.routes[0].distance/10)/100;return{km,valor:Math.round(km*gas*.1*100)/100};}
async function atualizarFreteCep(v){ped.cep=String(v||'').replace(/\D/g,'').slice(0,8);freteDistanciaKm=null;freteValorEstimado=null;if(ped.cep.length!==8){drawCart();return;}toast('Calculando frete...');try{const r=await calcularFreteCep(ped.cep);freteDistanciaKm=r.km;freteValorEstimado=r.valor;drawCart();toast('Frete calculado: '+r.km+' km.');}catch(e){drawCart();toast(e.message);}}
V.catalogo = () => {
  const c = CATS.find(x => x.id === cat), subs = c ? c.subcategorias : [];
  const list = PRODS.filter(p => (modoDona || p.ativo) && (cat === 'Todos' || p.categoria_id === cat) && (sub === 'Todas' || p.subcategoria_id === sub) && (generoFiltro === 'Todos' || p.genero === generoFiltro || p.genero === 'Unissex') && match(p.nome, p.descricao));
  return h('section', {}, head('Catálogo & Loja', 'Escolha a peça, o tamanho e o frete. O pedido segue pronto para o WhatsApp.', !modoDona && linkContatoWhatsApp(), modoDona && h('button', { class: 'btn', onclick: () => prodForm() }, '+ Novo Produto no Catálogo')),
    chips([['Todos', 'Todos'], ...CATS.map(x => [x.nome, x.id])], cat, v => { cat = v; sub = 'Todas'; render(); }),
    chips([['Todos os públicos', 'Todos'], ['Feminino', 'Feminino'], ['Masculino', 'Masculino']], generoFiltro, v => { generoFiltro = v; render(); }),
    subs.length > 0 && chips([['Todas', 'Todas'], ...subs.map(x => [x.nome, x.id])], sub, v => { sub = v; render(); }),
    list.length ? h('div', { class: 'grid' }, list.map(card)) : empty(PRODS.length ? 'Nenhuma peça encontrada.' : (modoDona ? 'Catálogo vazio. Clique em "+ Novo Produto no Catálogo".' : 'Em breve novas peças por aqui.')),
    h('footer', { class: 'mu', style: 'margin-top:36px;text-align:center;font-size:13px' },
      h('a', { href: URL_PRIVACIDADE, style: 'color:var(--pr)' }, 'Política de Privacidade (LGPD)')));
};
function card(p) {
  const disp = p.grade.filter(v => v.quantidade_estoque > 0);
  const tam = h('select', { 'aria-label': 'Tamanho' }, disp.map(v => h('option', { value: v.variacao_id }, v.tamanho)));
  const fr = h('select', { 'aria-label': 'Opção de frete' }, FRETES.map(([k, l]) => h('option', { value: k, selected: k === freteTipo ? 'selected' : false }, `${l} — ${brl(freteDe(k, p))}`)));
  const tot = h('b'), upd = () => { const f = freteDe(fr.value, p); tot.textContent = `${brl(p.preco)} + ${brl(f)} = ${brl(p.preco + f)}`; }; fr.onchange = upd; upd();
  return h('article', { class: 'card pc' }, h('div', { class: 'pi' }, p.foto_url ? h('img', { src: p.foto_url, alt: p.nome, loading: 'lazy' }) : 'Sem foto'),
    h('div', { class: 'pb' }, h('span', { class: 'tag' }, p.subcategoria || p.categoria), h('h3', {}, p.nome), h('p', { class: 'mu' }, p.descricao),
      disp.length && h('label', { class: 'sl' }, 'Tamanho', tam), disp.length && h('label', { class: 'sl' }, 'Frete', fr), disp.length && h('div', { class: 'tot' }, 'Peça + frete: ', tot),
      disp.length && p.ativo ? h('button', { class: 'btn', onclick: () => addCart(tam.value, fr.value) }, 'Adicionar ao Pedido') : h('button', { class: 'btn', disabled: 'disabled' }, p.ativo ? 'Esgotado' : 'Inativo'),
      modoDona && h('div', { class: 'row' }, h('button', { class: 'lk', onclick: () => prodForm(p) }, 'Editar'), h('button', { class: 'lk d', onclick: () => delProd(p) }, 'Excluir'))));
}
const gradeTxt = p => p.grade.map(v => `${v.tamanho}:${v.quantidade_estoque}`).join(', ');
function prodForm(p) {
  const e = p || {}, subsAll = CATS.flatMap(c => c.subcategorias.map(s => [s.id, `${c.nome} › ${s.nome}`]));
  form(p ? 'Editar peça' : 'Novo produto', [{ k: 'nome', label: 'Nome da peça', val: e.nome }, { k: 'desc', label: 'Descrição (tecido, caimento, detalhes)', type: 'textarea', val: e.descricao },
    { k: 'cat', label: 'Categoria', type: 'select', opts: CATS.map(c => [c.id, c.nome]), val: e.categoria_id }, { k: 'sub', label: 'Subcategoria (da mesma categoria)', type: 'select', opts: [['', '—'], ...subsAll], val: e.subcategoria_id ?? '' }, { k: 'genero', label: 'Público', type: 'select', opts: [['Unissex','Unissex'],['Feminino','Feminino'],['Masculino','Masculino']], val: e.genero || 'Unissex' },
    { k: 'grade', label: 'Tamanhos e estoque (ex.: P:5, M:3, G:2)', max: 200, val: p ? gradeTxt(p) : '' }, { k: 'preco', label: 'Valor do produto (R$)', mode: 'decimal', val: e.preco },
    { k: 'frete', label: 'Frete específico (R$) — vazio = usar o padrão da loja', mode: 'decimal', val: e.frete_especifico ?? '' },
    { k: 'ativo', label: 'Situação', type: 'select', opts: [['1', 'Ativo (visível)'], ['0', 'Inativo']], val: e.ativo === false ? '0' : '1' },
    { k: 'url', label: 'Foto por link HTTPS (opcional)', max: 490, val: e.foto_url && !e.foto_url.includes('/storage/v1/') ? e.foto_url : '' }, { k: 'file', label: 'Ou envie uma foto (JPG/PNG/WebP até 2 MB)', type: 'file' }],
    v => act(async () => {
      const variacoes = v.grade.split(',').map(x => x.trim()).filter(Boolean).map(x => { const [t, n] = x.split(':'); return { tamanho: (t || '').trim(), quantidade_estoque: n === undefined ? 0 : n.trim() }; });
      await salvarProduto({ id: e.id, nome: v.nome, descricao: v.desc, categoria_id: v.cat, subcategoria_id: v.sub, genero: v.genero, preco: v.preco, frete_especifico: v.frete, ativo: v.ativo === '1',
        foto_url: v.url || (v.file ? '' : e.foto_url), variacoes }, v.file || null);
      PRODS = await listarCatalogoAdmin(); render();
    }, 'Produto salvo.'));
}
const delProd = p => confirmBox('Excluir "' + p.nome + '"?', () => act(async () => { await excluirProduto(p.id); PRODS = await listarCatalogoAdmin(); cart = cart.filter(c => findVar(c.vid)); saveCart(); render(); }, 'Excluído.'));

/* ---------- Sacola, pedido e WhatsApp ---------- */
const saveCart = () => sessionStorage.setItem('vm_cart', JSON.stringify({ c: cart, f: freteTipo }));
function loadCart() {
  try { const o = JSON.parse(sessionStorage.getItem('vm_cart')); if (!o) return; if (FRETES.some(f => f[0] === o.f)) freteTipo = o.f;
    (o.c || []).slice(0, 50).forEach(x => { const f = UUID.test(x.vid) && findVar(x.vid); if (f && Number.isInteger(x.qtd) && x.qtd > 0) cart.push({ vid: x.vid, qtd: Math.min(x.qtd, f.v.quantidade_estoque) }); }); } catch { /* ignora */ }
}
function addCart(vid, fid) {
  const f = findVar(vid); if (!f) return toast('Item indisponível.'); const c = cart.find(x => x.vid === vid);
  if ((c ? c.qtd : 0) + 1 > f.v.quantidade_estoque) return toast('Quantidade máxima em estoque atingida.');
  c ? c.qtd++ : cart.push({ vid, qtd: 1 }); freteTipo = fid; ultimo = null; saveCart(); toast('Adicionado ao pedido.'); drawCart();
}
function calc() {
  const items = []; let sub = 0;
  cart.forEach(c => { const f = findVar(c.vid); if (!f || !f.p.ativo) return; const qn = Math.min(c.qtd, f.v.quantidade_estoque); if (qn < 1) return; items.push({ ...f, c, q: qn }); sub += f.p.preco * qn; });
  const base = Number(CFG['frete_' + freteTipo] ?? 0), fr = !items.length ? 0 : freteTipo === 'retirada' ? base : freteTipo === 'local' && freteValorEstimado != null ? freteValorEstimado : Math.max(...items.map(i => Number(i.p.frete_especifico ?? base)));
  return { items, sub: r2(sub), fr, total: r2(sub + fr) };
}
function linkWA(v, end) {
  const w = CFG.whatsapp_comercial; if (!/^\d{10,13}$/.test(w || '')) return null;
  const L = [`*Novo pedido — ${CFG.nome_loja}* (nº ${v.id.slice(0, 8)})`, `Cliente: ${v.cliente_nome}`, `Entrega: ${txt(end, 120) || 'não informado'}`, `Pagamento: ${v.forma_pagamento}`, '',
    ...v.venda_itens.map((i, n) => `${n + 1}) ${i.produto_nome} — Tam ${i.tamanho} — ${i.quantidade}x ${brl(i.preco_unitario)} = ${brl(i.subtotal)}`), '', `Produtos: ${brl(v.valor_produtos)}`, `Frete: ${brl(v.valor_frete)}`, `*Total: ${brl(v.valor_total)}*`];
  return 'https://wa.me/' + w + '?text=' + encodeURIComponent(L.join('\n'));
}
async function finalizar(btn) {
  if (!sessao.logada) { saveCart(); location.href = URL_LOGIN; return; }
  const k = calc(); if (!k.items.length) return toast('Sacola vazia.'); btn.disabled = true;
  const ok = await act(async () => {
    if(freteTipo==='local'&&(!ped.cep||freteValorEstimado==null))throw Error('Informe o CEP e aguarde o cálculo do frete.');
    const id = await finalizarPedidoCliente(k.items.map(i => ({ variacao_id: i.c.vid, quantidade: i.q })), freteTipo, ped.pag, k.fr);
    cart = []; saveCart(); await Promise.all([reConta(), rePub()]); ultimo = { v: PEDIDOS.find(x => x.id === id), end: ped.end + (ped.cep ? ' · CEP '+ped.cep : '') + (freteDistanciaKm!=null ? ' · '+freteDistanciaKm+' km' : '') };
  });
  btn.disabled = false; if (ok) { render(); }
}
function drawCart() {
  const n = cart.reduce((a, c) => a + c.qtd, 0), show = view === 'catalogo'; $('#cartBtn').hidden = !show; $('#cc').textContent = n; if (!show) $('#cart').classList.remove('open');
  const close = h('button', { class: 'lk', onclick: () => $('#cart').classList.remove('open') }, 'Fechar'), top = h('div', { class: 'ph' }, h('h2', {}, 'Seu pedido'), close);
  if (ultimo && ultimo.v) {
    const v = ultimo.v, wa = linkWA(v, ultimo.end);
    return $('#cartBody').replaceChildren(top, h('div', { class: 'card' }, h('h3', {}, 'Pedido registrado!'), h('p', { class: 'mu' }, `Nº ${v.id.slice(0, 8)} · ${v.status} · ${brl(v.valor_total)}`),
      h('p', {}, 'O estoque foi reservado. Envie o resumo para a loja confirmar:'),
      wa ? h('a', { class: 'btn wa', href: wa, target: '_blank', rel: 'noopener noreferrer', style: 'display:block;text-align:center;text-decoration:none' }, 'Enviar pelo WhatsApp ↗') : h('p', { class: 'mu' }, 'A loja entrará em contato.'),
      h('br'), h('button', { class: 'btn ghost', onclick: () => { ultimo = null; drawCart(); } }, 'Fazer novo pedido')));
  }
  const k = calc();
  $('#cartBody').replaceChildren(
    top,
    ...(k.items.length ? [
      ...k.items.map(i => h('div', { class: 'ci' }, thumb(i.p), h('div', {}, h('b', {}, i.p.nome), h('div', { class: 'mu' }, `Tam ${i.v.tamanho} · ${brl(i.p.preco)}`)),
        h('button', { class: 'qb', 'aria-label': 'Diminuir', onclick: () => { i.c.qtd--; if (i.c.qtd < 1) cart = cart.filter(x => x !== i.c); saveCart(); drawCart(); } }, '−'), h('b', {}, i.q),
        h('button', { class: 'qb', 'aria-label': 'Aumentar', onclick: () => { i.c.qtd < i.v.quantidade_estoque ? i.c.qtd++ : toast('Limite do estoque.'); saveCart(); drawCart(); } }, '+'))),
      h('label', { class: 'f' }, 'Frete', h('select', { onchange: e => { freteTipo = e.target.value; freteDistanciaKm=null; freteValorEstimado=null; saveCart(); drawCart(); } }, FRETES.map(([key, l]) => h('option', { value: key, selected: key === freteTipo ? 'selected' : false }, key==='local'?l+' — calculado por CEP':`${l} — ${brl(CFG['frete_' + key])}`)))),
      freteTipo==='local' && h('label',{class:'f'},'CEP de entrega',h('input',{value:ped.cep||'',inputmode:'numeric',maxlength:8,placeholder:'00000000',oninput:e=>{ped.cep=e.target.value.replace(/\D/g,'').slice(0,8);},onchange:e=>atualizarFreteCep(e.target.value)})),
      freteTipo==='local' && h('p',{class:'mu'},freteDistanciaKm==null?'Informe o CEP para calcular a distância e o frete pela gasolina.':`Distância estimada: ${freteDistanciaKm} km · Frete: ${brl(freteValorEstimado)}`),
      h('div', { class: 'sum' }, h('span', {}, 'Produtos'), h('span', {}, brl(k.sub))),
      h('div', { class: 'sum' }, h('span', {}, 'Frete'), h('span', {}, brl(k.fr))),
      h('div', { class: 'sum t' }, h('span', {}, 'Total Geral'), h('span', {}, brl(k.total))),
      h('p', { class: 'mu' }, 'Valores conferidos pelo sistema ao finalizar.'),
      h('br'),
      h('label', { class: 'f' }, 'Endereço / bairro para entrega', h('input', { value: ped.end || PERFIL?.endereco || '', maxlength: 120, oninput: e => { ped.end = txt(e.target.value, 120); } })),
      h('label', { class: 'f' }, 'Forma de pagamento', h('select', { onchange: e => { ped.pag = e.target.value; } }, PAGS.map(x => h('option', { value: x, selected: x === ped.pag ? 'selected' : false }, x)))),
      h('button', { class: 'btn wa', onclick: e => { if (!ped.end && PERFIL?.endereco) ped.end = PERFIL.endereco; finalizar(e.currentTarget); } }, sessao.logada ? 'Finalizar Pedido ↗' : 'Fazer login para finalizar')
    ] : [
      h('p', { class: 'empty' }, 'Sua sacola está vazia.')
    ])
  );
}

/* ---------- Minha conta (cliente) ---------- */
V.conta = () => {
  const p = PERFIL || {}, f = (l, v, a = {}) => { const i = h('input', { value: v ?? '', maxlength: 120, ...a }); return [h('label', { class: 'f' }, l, i), i]; };
  const [l1, iN] = f('Nome', p.nome, { maxlength: 80 }), [l2, iT] = f('Telefone (com DDD)', p.telefone, { inputmode: 'tel', maxlength: 13 }), [l3, iE] = f('E-mail de contato', p.email, { type: 'email' }), [l4, iA] = f('Endereço', p.endereco, { maxlength: 200 });
  return h('section', {}, head('Minha conta', 'Seus dados e pedidos. Só você enxerga estas informações.'),
    h('div', { class: 'card' }, h('h2', {}, 'Meus dados'), h('br'), l1, l2, l3, l4,
      h('button', { class: 'btn', onclick: () => act(async () => { PERFIL = await atualizarMeuPerfil({ nome: iN.value, telefone: iT.value, email: iE.value, endereco: iA.value }); render(); }, 'Dados salvos.') }, 'Salvar')),
    h('br'), h('h2', {}, 'Meus pedidos'), h('br'),
    table(['Data', 'Itens', 'Total', 'Pagamento', 'Status', ''], PEDIDOS.map(v => [dataBR(v.data_venda), itensTxt(v), brl(v.valor_total), v.forma_pagamento, badge(v.status),
      v.status === 'Pendente' ? h('button', { class: 'lk d', onclick: () => confirmBox('Cancelar este pedido?', () => act(async () => { await cancelarMeuPedido(v.id); await Promise.all([reConta(), rePub()]); render(); }, 'Pedido cancelado.')) }, 'Cancelar') : '—']), 'Você ainda não fez pedidos.'));
};

/* ---------- Dashboard / Relatórios ---------- */
V.dashboard = () => {
  const m = calcularMetricasReais(VENDAS, CLIS), lab = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const qa = (t, s, ic, p) => h('button', { class: 'card qa', onclick: () => go(p) }, h('span', { class: 'ic', 'aria-hidden': 'true' }, ic), h('span', {}, h('b', {}, t), h('br'), h('span', { class: 'mu' }, s)));
  const mm = (l, v) => h('div', { class: 'mm' }, h('span', { class: 'mu' }, l), h('span', { class: 'num' }, v));
  const pc = m.porCategoria.map(c => [c.categoria, c.total]);
  return h('section', {}, head('Dashboard', 'Visão geral de ' + (CFG.nome_loja || 'sua loja') + ', calculada com os registros reais (pedidos pagos, enviados e entregues).'),
    h('div', { class: 'g2' }, h('div', { class: 'g4' }, qa('Vendas', 'Registre suas vendas', '¤', 'vendas'), qa('Estoque', 'Controle seu estoque', '▤', 'estoque'), qa('Clientes', 'Gerencie seus clientes', '☺', 'clientes'), qa('Relatórios', 'Acompanhe o desempenho', '▥', 'relatorios')),
      h('div', { class: 'card' }, h('h2', {}, 'Visão Geral ', h('span', { class: 'mu' }, 'Últimos 30 dias')), h('div', { class: 'g4' }, mm('Vendas', m.vendas30), mm('Faturamento', brl(m.faturamento30)), mm('Produtos vendidos', m.produtosVendidos30), mm('Clientes ativos', m.clientesAtivos30)),
        m.pedidosPendentes > 0 && h('p', {}, h('button', { class: 'lk', onclick: () => go('vendas') }, `${m.pedidosPendentes} pedido(s) pendente(s) aguardando você →`)))),
    h('div', { class: 'g2' }, h('div', { class: 'card' }, h('h2', {}, 'Seu crescimento ', h('span', { class: 'mu' }, 'Últimos 7 dias')), lineChart(m.serie7dias.map(x => x.total), m.serie7dias.map(x => lab[x.data.getDay()]))),
      h('div', { class: 'card' }, h('h2', {}, 'Vendas por categoria'), h('div', { class: 'row' }, donut(pc), h('div', { class: 'leg' }, pc.map((c, i) => h('span', {}, h('i', { style: 'background:' + COR[i % COR.length] }), c[0] + ' — ' + brl(c[1]))))))));
};
V.relatorios = () => {
  const m = calcularMetricasReais(VENDAS, CLIS), ind = (l, v) => h('div', { class: 'mm' }, h('span', { class: 'mu' }, l), h('b', { class: 'num' }, v));
  return h('section', {}, head('Relatórios', 'Desempenho calculado com os seus dados reais.', h('button', { class: 'btn', onclick: () => window.print() }, 'Exportar PDF')),
    h('div', { class: 'g2' }, h('div', { class: 'card' }, h('h2', {}, 'Faturamento mensal (últimos 6 meses)'), bars(m.faturamentoMensal.map(x => x.total), m.faturamentoMensal.map(x => x.data.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')))),
      h('div', { class: 'card ind' }, h('h2', {}, 'Indicadores Chave'), ind('Ticket Médio por Venda', brl(m.ticketMedio)), ind('Método Preferido', m.metodoPreferido || '—'), ind('Produto Campeão', m.produtoCampeao || '—'),
        ind('Crescimento semanal', m.crescimentoSemanalPct == null ? '—' : m.crescimentoSemanalPct.toFixed(1) + '%'))));
};

/* ---------- Vendas ---------- */
V.vendas = () => {
  const vs = VENDAS.filter(v => (fPag === 'Todos' || v.forma_pagamento === fPag) && (fDias === 0 || Date.now() - new Date(v.data_venda) <= fDias * 864e5) && match(v.cliente_nome, itensTxt(v)));
  const sel = (opts, cur, fn) => h('select', { onchange: e => fn(e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(cur) ? 'selected' : false }, l)));
  const stSel = v => v.status === 'Cancelado' ? badge('Cancelado') : h('select', { 'aria-label': 'Status', onchange: e => act(async () => { await atualizarStatusVenda(v.id, e.target.value); await Promise.all([reAdm(), rePub()]); render(); }, 'Status atualizado.') },
    ['Pendente', 'Pago', 'Enviado', 'Entregue', 'Cancelado'].map(s => h('option', { value: s, selected: s === v.status ? 'selected' : false }, s)));
  return h('section', {}, head('Vendas', 'Pedidos do site e vendas registradas por você.', sel([['Todos', 'Todos pagamentos'], ...PAGS.map(p => [p, p])], fPag, v => { fPag = v; render(); }), sel([[7, 'Últimos 7 dias'], [30, 'Últimos 30 dias'], [0, 'Todo o período']], fDias, v => { fDias = +v; render(); }), h('button', { class: 'btn', onclick: vendaForm }, '+ Nova Venda')),
    table(['Data', 'Cliente', 'Produtos', 'Total', 'Pagamento', 'Status', 'Ações'], vs.map(v => [dataBR(v.data_venda), v.cliente_nome, itensTxt(v), brl(v.valor_total), h('span', { class: 'bd' }, v.forma_pagamento), stSel(v),
      h('div', { class: 'row' }, h('button', { class: 'lk', onclick: () => comprovante(v) }, 'Comprovante'), h('button', { class: 'lk d', onclick: () => confirmBox('Excluir esta venda? (O estoque NÃO volta; para devolver, cancele em vez de excluir.)', () => act(async () => { await excluirVenda(v.id); await reAdm(); render(); }, 'Venda excluída.')) }, 'Excluir'))]), 'Nenhuma venda neste filtro.'));
};
function vendaForm() {
  const vars = PRODS.filter(p => p.ativo).flatMap(p => p.grade.filter(v => v.quantidade_estoque > 0).map(v => [v.variacao_id, `${p.nome} (${v.tamanho}) — ${brl(p.preco)} · ${v.quantidade_estoque} un`]));
  if (!vars.length) return toast('Cadastre um produto com estoque antes de registrar vendas.');
  form('Nova venda', [{ k: 'cid', label: 'Cliente cadastrado', type: 'select', opts: [['', '— avulso (digite o nome abaixo) —'], ...CLIS.map(c => [c.id, c.nome])] }, { k: 'nome', label: 'Nome (se avulso)' },
    { k: 'vid', label: 'Produto / tamanho', type: 'select', opts: vars }, { k: 'qtd', label: 'Quantidade', mode: 'numeric', val: 1 }, { k: 'frete', label: 'Frete (R$)', mode: 'decimal', val: 0 },
    { k: 'pag', label: 'Pagamento', type: 'select', opts: PAGS }, { k: 'st', label: 'Status', type: 'select', opts: ['Pago', 'Pendente', 'Enviado', 'Entregue'] }],
    v => act(async () => { await registrarVenda({ cliente_id: v.cid || null, cliente_nome: v.nome, itens: [{ variacao_id: v.vid, quantidade: v.qtd }], valor_frete: v.frete, forma_pagamento: v.pag, status: v.st }); await Promise.all([reAdm(), rePub()]); render(); }, 'Venda registrada.'));
}
const comprovante = v => modal('Comprovante', h('div', {}, h('p', {}, 'Data: ' + new Date(v.data_venda).toLocaleString('pt-BR')), h('p', {}, 'Cliente: ' + v.cliente_nome),
  ...(v.venda_itens || []).map(i => h('p', {}, `${i.quantidade}x ${i.produto_nome}${i.tamanho ? ' (Tam ' + i.tamanho + ')' : ''} — ${brl(i.subtotal)}`)), h('p', {}, `Produtos ${brl(v.valor_produtos)} · Frete ${brl(v.valor_frete)}`), h('p', {}, 'Pagamento: ' + v.forma_pagamento + ' · ' + v.status), h('h3', {}, 'Total: ' + brl(v.valor_total))), c => [h('button', { class: 'btn', onclick: c }, 'Fechar')]);

/* ---------- Estoque ---------- */
V.estoque = () => {
  const rows = PRODS.filter(p => match(p.nome, p.categoria)).flatMap(p => p.grade.map(v => [h('span', {}, thumb(p), p.nome + (p.ativo ? '' : ' (inativo)')), v.tamanho, p.categoria, brl(p.preco), v.quantidade_estoque,
    h('span', { class: 'bd ' + (v.quantidade_estoque > 3 ? 'ok' : 'wa') }, v.quantidade_estoque > 3 ? 'Em estoque' : v.quantidade_estoque === 0 ? 'Esgotado' : 'Estoque baixo'),
    h('div', { class: 'row' }, ...[['−', 'Diminuir', -1], ['+', 'Aumentar', 1]].map(([s, a, d]) => h('button', { class: 'qb', 'aria-label': a + ' estoque', onclick: () => act(async () => { const n = Math.max(0, v.quantidade_estoque + d); await atualizarEstoqueRapido(v.variacao_id, n); v.quantidade_estoque = n; render(); }) }, s))),
    h('div', { class: 'row' }, h('button', { class: 'lk', onclick: () => prodForm(p) }, 'Editar'), h('button', { class: 'lk d', onclick: () => delProd(p) }, 'Excluir'))]));
  return h('section', {}, head('Estoque', 'Controle as quantidades por tamanho. O catálogo atualiza junto.', h('button', { class: 'btn', onclick: () => prodForm() }, '+ Novo Produto')),
    table(['Produto', 'Tam.', 'Categoria', 'Preço Unit.', 'Quantidade', 'Status', 'Ajuste Rápido', 'Ações'], rows, 'Nenhum produto cadastrado.'));
};

/* ---------- Clientes ---------- */
V.clientes = () => {
  const cs = CLIS.filter(c => match(c.nome, c.telefone)), tc = c => VENDAS.filter(v => v.cliente_id === c.id && ['Pago', 'Enviado', 'Entregue'].includes(v.status)).reduce((a, v) => a + Number(v.valor_total), 0);
  return h('section', {}, head('Clientes', 'Quem cadastrou no site e quem você cadastrou.', h('button', { class: 'btn', onclick: () => cliForm() }, '+ Novo Cliente')),
    table(['Nome', 'Telefone', 'E-mail', 'Origem', 'Total de Compras', 'Detalhes'], cs.map(c => [c.nome, c.telefone || '—', c.email || '—', c.usuario_id ? 'Conta no site' : 'Manual', h('span', { class: 'bd' }, brl(tc(c))),
      h('div', { class: 'row' }, h('button', { class: 'lk', onclick: () => cliForm(c) }, 'Editar'), h('button', { class: 'lk d', onclick: () => confirmBox('Excluir cliente? O histórico de vendas é mantido.', () => act(async () => { await excluirCliente(c.id); await reAdm(); render(); }, 'Cliente excluído.')) }, 'Excluir'))]), 'Nenhum cliente ainda.'));
};
async function cliForm(c) {
  let obs = ''; if (c) { try { obs = await obterObservacoesCliente(c.id); } catch (e) { return toast(e.message); } } const e = c || {};
  form(c ? 'Editar cliente' : 'Novo cliente', [{ k: 'nome', label: 'Nome', val: e.nome }, { k: 'tel', label: 'Telefone (com DDD)', mode: 'tel', val: e.telefone }, { k: 'email', label: 'E-mail', type: 'email', val: e.email }, { k: 'end', label: 'Endereço', max: 200, val: e.endereco },
    { k: 'obs', label: 'Observações internas (o cliente não vê)', type: 'textarea', max: 500, val: obs }],
    v => act(async () => { await salvarCliente({ id: e.id, nome: v.nome, telefone: v.tel, email: v.email, endereco: v.end, observacoes: v.obs }); await reAdm(); render(); }, 'Cliente salvo.'));
}

/* ---------- Configurações ---------- */
V.config = () => {
  const f = (l, v, a = {}) => { const i = h('input', { value: v ?? '', maxlength: 60, ...a }); return [h('label', { class: 'f' }, l, i), i]; };
  const [a1, iL] = f('Nome da Loja', CFG.nome_loja), [a2, iV] = f('Nome da Vendedora', CFG.nome_vendedora, { maxlength: 40 }), [a3, iW] = f('WhatsApp que recebe os pedidos (55 + DDD + número)', CFG.whatsapp_comercial, { maxlength: 13, inputmode: 'numeric' }), [aCep,iCep]=f('CEP de origem da loja',CFG.cep_origem,{maxlength:8,inputmode:'numeric'}), [aGas,iGas]=f('Preço atual da gasolina (R$/litro)',CFG.preco_gasolina,{inputmode:'decimal'}),
    [a4, iR] = f('Frete — Retirada na loja (R$)', CFG.frete_retirada, { inputmode: 'decimal' }), [a5, iLo] = f('Frete — Entrega local (R$)', CFG.frete_local, { inputmode: 'decimal' }), [a6, iEn] = f('Frete — Envio / Correios (R$)', CFG.frete_envio, { inputmode: 'decimal' });
  const iStatus = h('select', {}, h('option', { value: 'true' }, 'Aberta — aceita pedidos'), h('option', { value: 'false' }, 'Fechada — pausada'));
  iStatus.value = String(CFG.loja_aberta !== false);
  const a7 = h('label', { class: 'f' }, 'Status atual da loja', iStatus);
  return h('section', {}, head('Configurações', 'Painel da dona da loja.'), h('div', { class: 'card' }, h('h2', {}, 'Loja e fretes'), h('br'), a1, a2, a3, a7, aCep, aGas, a4, a5, a6,
    h('button', { class: 'btn', onclick: () => act(async () => { CFG = await salvarConfiguracoesLoja({ nome_loja: iL.value, nome_vendedora: iV.value, whatsapp_comercial: iW.value, cep_origem: iCep.value, preco_gasolina: iGas.value, frete_retirada: iR.value, frete_local: iLo.value, frete_envio: iEn.value, loja_aberta: iStatus.value === 'true' }); render(); }, 'Configurações salvas.') }, 'Salvar'),
    h('p', { class: 'mu' }, 'O frete local usa a distância por rota entre os CEPs. Referência inicial: km × preço da gasolina × 0,10. Atualize o preço da gasolina quando necessário. Fretes específicos por peça continuam disponíveis para outras modalidades.')));
};
V.suporte = () => h('section', {}, head('Suporte'), h('div', { class: 'card' }, h('p', {}, 'Seus dados ficam no Supabase, com cópia de segurança do provedor. Para suporte, entre em contato com o administrador do sistema.'),
  h('p', {}, h('a', { href: URL_PRIVACIDADE }, 'Política de Privacidade'))));

/* ---------- inicialização ---------- */
try {
  const { data } = await sb.auth.getSession(); sessao.logada = !!data.session;
  if (sessao.logada) { sessao.admin = await verificarSessaoAdmin(); modoDona = sessao.admin; }
  await rePub();
  if (sessao.logada) await reConta().catch(() => {});
  if (sessao.admin) await reAdm();
  if (sessao.admin) {
    await atualizarNotificacoes();
    await iniciarRealtimeNotificacoes();
  }
  loadCart();
} catch (e) { console.error(e); toast(e.message || 'Erro ao carregar dados.'); }
view = modoDona ? 'dashboard' : 'catalogo'; render();
