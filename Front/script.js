'use strict';
/* VendoMais — app estático. Sem innerHTML: todo texto entra via DOM/textContent (anti-XSS).
   Dados em localStorage. Nenhum dado fictício: a loja começa vazia. */
const KEY='vendomais_v1',LK='vendomais_lock';
const CATS=['Roupas','Calçados','Acessórios','Outros'];
const SUB=['Camisetas & Blusas','Calças & Alfaiataria','Vestidos & Conjuntos','Casacos & Jaquetas','Moda Íntima & Praia'];
const TAMS=['PP','P','M','G','GG','G1','Único','34','36','38','40','42','44'];
const COR={Roupas:'#5B21B6',Calçados:'#F59E0B',Acessórios:'#3B82F6',Outros:'#14B8A6'};
const PAGS=['Pix','Cartão','Dinheiro'];
const PAGES=[['dashboard','Dashboard','⌂'],['catalogo','Catálogo & Loja','❖'],['vendas','Vendas','¤'],['estoque','Estoque','▤'],['clientes','Clientes','☺'],['relatorios','Relatórios','▥'],['config','Configurações','⚙'],['suporte','Suporte','?']];
const $=s=>document.querySelector(s);

/* ---------- utilitários seguros ---------- */
function h(t,a={},...c){const e=document.createElement(t);for(const k in a){const v=a[k];if(v===false||v==null)continue;if(k==='class')e.className=v;else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else e.setAttribute(k,v)}
  c.flat(9).forEach(x=>{if(x===false||x==null)return;e.append(x.nodeType?x:document.createTextNode(String(x)))});return e}
const brl=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const txt=(v,n=120)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const num=(v,max=1e6)=>{const n=typeof v==='string'?parseFloat(v.replace(',','.')):Number(v);return Number.isFinite(n)&&n>=0&&n<=max?Math.round(n*100)/100:null};
const int=(v,max=1e5)=>{const n=num(v,max);return n!==null&&Number.isInteger(n)?n:null};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const r2=n=>Math.round(n*100)/100;
function safeUrl(u){try{const x=new URL(u);return x.protocol==='https:'&&!/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|169\.254\.|\[)/i.test(x.hostname)&&!/\.(local|internal)$/i.test(x.hostname)}catch{return false}}
const okImg=u=>typeof u==='string'&&u.length<3e6&&(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u)||(u.length<500&&safeUrl(u)));
async function sha(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('vm:'+s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
let tt;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('show'),2800)}

/* ---------- estado (validado ao carregar/importar) ---------- */
const def=()=>({cfg:{loja:'Minha Loja',vend:'Ana',whats:'',pin:'',fretes:[{id:'f1',nome:'Retirada na loja',valor:0}]},prods:[],vendas:[],clis:[]});
function norm(r){const d=def(),c=r.cfg||{};
  return{cfg:{loja:txt(c.loja,60)||d.cfg.loja,vend:txt(c.vend,40)||'Ana',whats:String(c.whats||'').replace(/\D/g,'').slice(0,13),pin:/^[a-f0-9]{64}$/.test(c.pin)?c.pin:'',
    fretes:(Array.isArray(c.fretes)?c.fretes:d.cfg.fretes).slice(0,20).map(f=>({id:txt(f.id,12)||uid(),nome:txt(f.nome,50),valor:num(f.valor,1e4)??0})).filter(f=>f.nome)},
  prods:(Array.isArray(r.prods)?r.prods:[]).slice(0,500).map(p=>({id:txt(p.id,12)||uid(),nome:txt(p.nome,80),desc:txt(p.desc,400),cat:CATS.includes(p.cat)?p.cat:'Outros',sub:SUB.includes(p.sub)?p.sub:'',tams:(Array.isArray(p.tams)?p.tams:[]).filter(t=>TAMS.includes(t)),preco:num(p.preco)??0,qtd:int(p.qtd)??0,img:okImg(p.img)?p.img:''})).filter(p=>p.nome),
  vendas:(Array.isArray(r.vendas)?r.vendas:[]).slice(0,5000).map(v=>({id:txt(v.id,12)||uid(),data:num(v.data,4e12)??Date.now(),cliente:txt(v.cliente,80),pag:PAGS.includes(v.pag)?v.pag:'Pix',total:num(v.total)??0,
    itens:(Array.isArray(v.itens)?v.itens:[]).slice(0,50).map(i=>({nome:txt(i.nome,80),cat:CATS.includes(i.cat)?i.cat:'Outros',tam:txt(i.tam,6),qtd:int(i.qtd)??1,preco:num(i.preco)??0}))})),
  clis:(Array.isArray(r.clis)?r.clis:[]).slice(0,2000).map(x=>({id:txt(x.id,12)||uid(),nome:txt(x.nome,80),tel:String(x.tel||'').replace(/\D/g,'').slice(0,13),email:txt(x.email,80)})).filter(x=>x.nome)}}
function load(){try{const r=JSON.parse(localStorage.getItem(KEY));return r?norm(r):def()}catch{return def()}}
let S=load();
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch{toast('Não foi possível salvar (armazenamento cheio). Use fotos menores.')}}

/* ---------- estado de tela ---------- */
let admin=!S.cfg.pin,view=admin?'dashboard':'catalogo',cat='Todos',sub='Todas as Roupas',q='',cart=[],freteId='',ped={nome:'',end:'',pag:'Pix'},fPag='Todos',fDias=30;
const V={};

/* ---------- modal e formulário ---------- */
function modal(title,body,actions){const o=h('div',{class:'ov',role:'dialog','aria-modal':'true','aria-label':title},h('div',{class:'md card'},h('h2',{},title),body,h('div',{class:'row end'},actions(()=>o.remove()))));document.body.append(o);o.querySelector('input,select,textarea,button')?.focus();return o}
document.addEventListener('keydown',e=>{if(e.key==='Escape'){const o=[...document.querySelectorAll('.ov')].pop();o&&o.remove()}});
function form(title,fields,onSave,okLabel='Salvar'){
  const els={};
  const body=h('div',{},fields.map(f=>{let i;
    if(f.type==='select'){i=h('select',{},f.opts.map(o=>{const [v,l]=Array.isArray(o)?o:[o,o];return h('option',{value:v},l)}));i.set=v=>{i.value=v??''}}
    else if(f.type==='multi'){i=h('div',{class:'chips'},f.opts.map(o=>h('label',{class:'chip'},h('input',{type:'checkbox',value:o}),' '+o)));i.get=()=>[...i.querySelectorAll('input:checked')].map(x=>x.value);i.set=v=>i.querySelectorAll('input').forEach(x=>{x.checked=(v||[]).includes(x.value)})}
    else if(f.type==='textarea'){i=h('textarea',{rows:3,maxlength:f.max||400})}
    else if(f.type==='file'){i=h('input',{type:'file',accept:'image/jpeg,image/png,image/webp'});i.data='';i.get=()=>i.data;i.set=()=>{};
      i.addEventListener('change',()=>{const fl=i.files[0];i.data='';if(!fl)return;
        if(!['image/jpeg','image/png','image/webp'].includes(fl.type)||fl.size>2*1024*1024){i.value='';return toast('Use JPG, PNG ou WebP de até 2 MB.')}
        const r=new FileReader();r.onload=()=>{okImg(r.result)?i.data=r.result:toast('Imagem inválida.')};r.readAsDataURL(fl)})}
    else i=h('input',{type:f.type||'text',maxlength:f.max||80,inputmode:f.mode,autocomplete:'off'});
    if(f.val!=null)i.set?i.set(f.val):(i.value=f.val);
    els[f.k]=i;return h('label',{class:'f'},f.label,i)}));
  modal(title,body,close=>[h('button',{class:'btn ghost',onclick:close},'Cancelar'),h('button',{class:'btn',onclick:async()=>{const v={};for(const k in els)v[k]=els[k].get?els[k].get():els[k].value;if(await onSave(v)!==false)close()}},okLabel)])}
const confirmBox=(msg,fn)=>modal('Confirmar',h('p',{},msg),c=>[h('button',{class:'btn ghost',onclick:c},'Cancelar'),h('button',{class:'btn',onclick:()=>{fn();c()}},'Confirmar')]);

/* ---------- gráficos SVG (DOM seguro) ---------- */
const NS='http://www.w3.org/2000/svg';
function sv(t,a={},...c){const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);c.forEach(x=>e.append(x.nodeType?x:document.createTextNode(String(x))));return e}
function lineChart(vals,labels){const W=520,H=200,P=28,m=Math.max(...vals,1),n=vals.length;
  const pt=vals.map((v,i)=>[P+i*(W-2*P)/(n-1),H-P-(v/m)*(H-2*P)]);
  let d='M'+pt[0].join(' ');for(let i=1;i<n;i++){const mx=(pt[i-1][0]+pt[i][0])/2;d+=` C${mx} ${pt[i-1][1]},${mx} ${pt[i][1]},${pt[i][0]} ${pt[i][1]}`}
  return sv('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':'Gráfico de vendas dos últimos 7 dias'},
    sv('path',{d:d+` L${pt[n-1][0]} ${H-P} L${pt[0][0]} ${H-P}Z`,fill:'#5B21B6','fill-opacity':'.1'}),sv('path',{d,fill:'none',stroke:'#5B21B6','stroke-width':3,'stroke-linecap':'round'}),
    ...pt.map(p=>sv('circle',{cx:p[0],cy:p[1],r:4,fill:'#fff',stroke:'#5B21B6','stroke-width':2})),
    ...pt.map((p,i)=>sv('text',{x:p[0],y:H-8,'text-anchor':'middle','font-size':12,fill:'#6B7280'},labels[i])))}
function donut(data){const tot=data.reduce((a,b)=>a+b[1],0),R=70,C=2*Math.PI*R;let off=0;
  return sv('svg',{viewBox:'0 0 200 200',width:180,role:'img','aria-label':'Vendas por categoria'},sv('circle',{cx:100,cy:100,r:R,fill:'none',stroke:'#F3F4F6','stroke-width':26}),
    ...data.filter(d=>d[1]>0).map(d=>{const l=d[1]/tot*C,c=sv('circle',{cx:100,cy:100,r:R,fill:'none',stroke:COR[d[0]],'stroke-width':26,'stroke-dasharray':`${l} ${C-l}`,'stroke-dashoffset':-off,transform:'rotate(-90 100 100)'});off+=l;return c}))}
function bars(vals,labels){const W=560,H=240,P=30,m=Math.max(...vals,1),bw=(W-2*P)/vals.length;
  return sv('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':'Faturamento mensal'},...vals.flatMap((v,i)=>{const bh=(v/m)*(H-2*P-14),x=P+i*bw+bw*.2;return[sv('rect',{x,y:H-P-bh,width:bw*.6,height:bh,rx:6,fill:'#5B21B6'}),sv('text',{x:x+bw*.3,y:H-10,'text-anchor':'middle','font-size':12,fill:'#6B7280'},labels[i]),sv('text',{x:x+bw*.3,y:H-P-bh-5,'text-anchor':'middle','font-size':11,fill:'#111827'},v?Math.round(v):'')]}))}

/* ---------- cálculos ---------- */
const within=(v,d)=>d===0||Date.now()-v.data<=d*864e5;
const match=(...s)=>!q||s.join(' ').toLowerCase().includes(q.toLowerCase());
const empty=m=>h('div',{class:'empty card'},m);
const table=(heads,rows,msg)=>rows.length?h('div',{class:'tw'},h('table',{},h('thead',{},h('tr',{},heads.map(x=>h('th',{},x)))),h('tbody',{},rows.map(r=>h('tr',{},r.map(c=>h('td',{},c))))))):empty(msg);
const head=(t,sub,...btn)=>h('div',{class:'ph'},h('div',{},h('h1',{},t),sub&&h('p',{class:'mu'},sub)),h('div',{class:'row'},btn));
const thumb=p=>p.img?h('img',{class:'thumb',src:p.img,alt:'',loading:'lazy'}):h('span',{class:'thumb','aria-hidden':'true'},'▫');
const itensTxt=v=>v.itens.map(i=>`${i.qtd}x ${i.nome}`).join(', ')||'—';

/* ---------- navegação ---------- */
function go(p){view=p;$('#sb').classList.remove('open');render()}
function render(){
  if(!admin)view='catalogo';
  $('#nav').replaceChildren(...PAGES.filter(p=>admin||p[0]==='catalogo').map(p=>h('button',{class:'ni'+(p[0]===view?' on':''),onclick:()=>go(p[0]),'aria-current':p[0]===view?'page':false},h('span',{'aria-hidden':'true'},p[2]),p[1])));
  $('#modeBtn').textContent=admin?'Modo Cliente / Catálogo':'Modo Dona / Editar Valores';
  $('#hello').textContent='Olá, '+S.cfg.vend+'!';
  const ini=S.cfg.vend.slice(0,2).toUpperCase();$('#av').textContent=ini;$('#av2').textContent=ini;
  const m=$('#main');m.classList.remove('in');m.replaceChildren(V[view]());void m.offsetWidth;m.classList.add('in');drawCart()}
async function toggleMode(){
  if(admin){admin=false;view='catalogo';return render()}
  if(!S.cfg.pin){admin=true;return render()}
  const l=JSON.parse(localStorage.getItem(LK)||'{"n":0,"t":0}');
  if(Date.now()<l.t)return toast('Muitas tentativas. Aguarde '+Math.ceil((l.t-Date.now())/1000)+'s.');
  form('Entrar no Modo Dona',[{k:'pin',label:'PIN de acesso',type:'password',max:12,mode:'numeric'}],async v=>{
    if(await sha(v.pin)===S.cfg.pin){localStorage.removeItem(LK);admin=true;view='dashboard';render();return true}
    l.n++;if(l.n>=5)l.t=Date.now()+60000*Math.min(l.n-4,30);localStorage.setItem(LK,JSON.stringify(l));toast('PIN incorreto.');return false},'Entrar')}

/* ---------- Dashboard ---------- */
V.dashboard=()=>{const vs=S.vendas.filter(v=>within(v,30)),fat=vs.reduce((a,v)=>a+v.total,0),pv=vs.reduce((a,v)=>a+v.itens.reduce((b,i)=>b+i.qtd,0),0),ca=new Set(vs.map(v=>v.cliente.toLowerCase())).size;
  const dias=[...Array(7)].map((_,i)=>{const d=new Date();d.setDate(d.getDate()-6+i);return d}),
    vals=dias.map(d=>S.vendas.filter(v=>new Date(v.data).toDateString()===d.toDateString()).reduce((a,v)=>a+v.total,0)),
    porCat=CATS.map(c=>[c,S.vendas.filter(v=>within(v,30)).reduce((a,v)=>a+v.itens.filter(i=>i.cat===c).reduce((b,i)=>b+i.preco*i.qtd,0),0)]);
  const qa=(t,s,ic,p)=>h('button',{class:'card qa',onclick:()=>go(p)},h('span',{class:'ic','aria-hidden':'true'},ic),h('span',{},h('b',{},t),h('br'),h('span',{class:'mu'},s)));
  const mm=(l,v)=>h('div',{class:'mm'},h('span',{class:'mu'},l),h('span',{class:'num'},v));
  return h('section',{},head('Dashboard','Visão geral da '+S.cfg.loja+', calculada com os seus registros reais.'),
    h('div',{class:'g2'},h('div',{class:'g4'},qa('Vendas','Registre suas vendas','¤','vendas'),qa('Estoque','Controle seu estoque','▤','estoque'),qa('Clientes','Gerencie seus clientes','☺','clientes'),qa('Relatórios','Acompanhe o desempenho','▥','relatorios')),
      h('div',{class:'card'},h('h2',{},'Visão Geral ',h('span',{class:'mu'},'Últimos 30 dias')),h('div',{class:'g4'},mm('Vendas',vs.length),mm('Faturamento',brl(fat)),mm('Produtos vendidos',pv),mm('Clientes ativos',ca)))),
    h('div',{class:'g2'},h('div',{class:'card'},h('h2',{},'Seu crescimento ',h('span',{class:'mu'},'Últimos 7 dias')),lineChart(vals,dias.map(d=>['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][d.getDay()]))),
      h('div',{class:'card'},h('h2',{},'Vendas por categoria'),h('div',{class:'row'},donut(porCat),h('div',{class:'leg'},porCat.map(c=>h('span',{},h('i',{style:'background:'+COR[c[0]]}),c[0]+' — '+brl(c[1]))))))))};

/* ---------- Catálogo ---------- */
const chips=(arr,cur,fn)=>h('div',{class:'chips'},arr.map(c=>h('button',{class:'chip'+(c===cur?' on':''),onclick:()=>fn(c)},c)));
V.catalogo=()=>{const list=S.prods.filter(p=>(cat==='Todos'||p.cat===cat)&&(cat!=='Roupas'||sub==='Todas as Roupas'||p.sub===sub)&&match(p.nome,p.desc));
  return h('section',{},head('Catálogo & Loja','Escolha a peça, o tamanho e o frete. O pedido segue pronto para o WhatsApp.',admin&&h('button',{class:'btn',onclick:()=>prodForm()},'+ Novo Produto no Catálogo')),
    chips(['Todos',...CATS],cat,c=>{cat=c;sub='Todas as Roupas';render()}),cat==='Roupas'&&chips(['Todas as Roupas',...SUB],sub,c=>{sub=c;render()}),
    list.length?h('div',{class:'grid'},list.map(card)):empty(S.prods.length?'Nenhuma peça encontrada.':(admin?'Seu catálogo está vazio. Clique em "+ Novo Produto no Catálogo" para cadastrar a primeira peça.':'Em breve novas peças por aqui.')))};
function card(p){const ts=p.tams.length?p.tams:['Único'],tam=h('select',{'aria-label':'Tamanho'},ts.map(t=>h('option',{value:t},t))),
    fr=h('select',{'aria-label':'Opção de frete'},S.cfg.fretes.map(f=>h('option',{value:f.id},f.nome+' — '+brl(f.valor)))),tot=h('b'),
    upd=()=>{const f=S.cfg.fretes.find(x=>x.id===fr.value),v=f?f.valor:0;tot.textContent=`${brl(p.preco)} + ${brl(v)} = ${brl(p.preco+v)}`};fr.onchange=upd;upd();
  return h('article',{class:'card pc'},h('div',{class:'pi'},p.img?h('img',{src:p.img,alt:p.nome,loading:'lazy'}):'Sem foto'),
    h('div',{class:'pb'},h('span',{class:'tag'},p.sub||p.cat),h('h3',{},p.nome),h('p',{class:'mu'},p.desc),h('label',{class:'sl'},'Tamanho',tam),h('label',{class:'sl'},'Frete',fr),h('div',{class:'tot'},'Peça + frete: ',tot),
      p.qtd>0?h('button',{class:'btn',onclick:()=>addCart(p,tam.value,fr.value)},'Adicionar ao Pedido'):h('button',{class:'btn',disabled:'disabled'},'Esgotado'),
      admin&&h('div',{class:'row'},h('button',{class:'lk',onclick:()=>prodForm(p)},'Editar'),h('button',{class:'lk d',onclick:()=>delProd(p)},'Excluir'))))}
function prodForm(p){const e=p||{};
  form(p?'Editar peça':'Novo produto',[{k:'nome',label:'Nome da peça',val:e.nome},{k:'desc',label:'Descrição (tecido, caimento, detalhes)',type:'textarea',val:e.desc},{k:'cat',label:'Categoria',type:'select',opts:CATS,val:e.cat||'Roupas'},{k:'sub',label:'Subcategoria (para Roupas)',type:'select',opts:[['','—'],...SUB],val:e.sub||''},
    {k:'tams',label:'Tamanhos disponíveis',type:'multi',opts:TAMS,val:e.tams},{k:'preco',label:'Valor do produto (R$)',mode:'decimal',val:e.preco},{k:'qtd',label:'Quantidade em estoque',mode:'numeric',val:e.qtd},{k:'url',label:'Foto por link HTTPS (opcional)',max:490,val:e.img&&e.img.startsWith('https')?e.img:''},{k:'file',label:'Ou envie uma foto (JPG/PNG/WebP até 2 MB)',type:'file'}],
    v=>{const nome=txt(v.nome,80),preco=num(v.preco,1e5),qtd=int(v.qtd);
      if(!nome)return toast('Informe o nome da peça.'),false;if(preco===null||qtd===null)return toast('Preço e estoque devem ser números válidos, sem negativos.'),false;
      let img=e.img||'';if(v.file)img=v.file;else if(v.url){if(!okImg(v.url))return toast('Link de foto inválido: use https:// público.'),false;img=v.url}
      const o={id:e.id||uid(),nome,desc:txt(v.desc,400),cat:v.cat,sub:v.cat==='Roupas'?v.sub:'',tams:v.tams,preco,qtd,img};
      p?Object.assign(p,o):S.prods.push(o);save();render();toast('Produto salvo.')})}
const delProd=p=>confirmBox('Excluir "'+p.nome+'"?',()=>{S.prods=S.prods.filter(x=>x!==p);cart=cart.filter(c=>c.pid!==p.id);save();render()});

/* ---------- Sacola e WhatsApp ---------- */
const inCart=pid=>cart.filter(c=>c.pid===pid).reduce((a,c)=>a+c.qtd,0);
function addCart(p,tam,fid){if(inCart(p.id)>=p.qtd)return toast('Quantidade máxima em estoque atingida.');const c=cart.find(x=>x.pid===p.id&&x.tam===tam);c?c.qtd++:cart.push({pid:p.id,tam,qtd:1});freteId=fid;toast('Adicionado ao pedido.');drawCart()}
function calc(){const items=[];let sub=0;cart.forEach(c=>{const p=S.prods.find(x=>x.id===c.pid);if(!p)return;const q=Math.min(c.qtd,p.qtd);if(q<1)return;items.push({p,c,tam:c.tam,q});sub+=p.preco*q});
  const f=S.cfg.fretes.find(x=>x.id===freteId)||S.cfg.fretes[0],fr=items.length&&f?f.valor:0;return{items,sub:r2(sub),f,fr,total:r2(sub+fr)}}
function drawCart(){const n=cart.reduce((a,c)=>a+c.qtd,0),show=view==='catalogo';$('#cartBtn').hidden=!show;$('#cc').textContent=n;if(!show)$('#cart').classList.remove('open');
  const k=calc(),inp=(key,label,max)=>h('label',{class:'f'},label,h('input',{value:ped[key],maxlength:max,oninput:e=>{ped[key]=txt(e.target.value,max)}}));
  $('#cartBody').replaceChildren(h('div',{class:'ph'},h('h2',{},'Seu pedido'),h('button',{class:'lk',onclick:()=>$('#cart').classList.remove('open')},'Fechar')),
    k.items.length?[...k.items.map(i=>h('div',{class:'ci'},thumb(i.p),h('div',{},h('b',{},i.p.nome),h('div',{class:'mu'},`Tam ${i.tam} · ${brl(i.p.preco)}`)),
      h('button',{class:'qb','aria-label':'Diminuir',onclick:()=>{i.c.qtd--;if(i.c.qtd<1)cart=cart.filter(x=>x!==i.c);drawCart()}},'−'),h('b',{},i.q),h('button',{class:'qb','aria-label':'Aumentar',onclick:()=>{inCart(i.p.id)<i.p.qtd?i.c.qtd++:toast('Limite do estoque.');drawCart()}},'+'))),
      h('label',{class:'f'},'Frete',h('select',{onchange:e=>{freteId=e.target.value;drawCart()}},S.cfg.fretes.map(f=>h('option',{value:f.id,selected:f===k.f?'selected':false},f.nome+' — '+brl(f.valor))))),
      h('div',{class:'sum'},h('span',{},'Produtos'),h('span',{},brl(k.sub))),h('div',{class:'sum'},h('span',{},'Frete'),h('span',{},brl(k.fr))),h('div',{class:'sum t'},h('span',{},'Total Geral'),h('span',{},brl(k.total))),
      h('br'),inp('nome','Seu nome',60),inp('end','Endereço / bairro para entrega',120),
      h('label',{class:'f'},'Forma de pagamento',h('select',{onchange:e=>{ped.pag=e.target.value}},PAGS.map(x=>h('option',{value:x,selected:x===ped.pag?'selected':false},x)))),
      h('button',{class:'btn wa',onclick:sendWA},'Finalizar Pedido no WhatsApp ↗')]:h('p',{class:'empty'},'Sua sacola está vazia.'))}
function sendWA(){const k=calc();if(!k.items.length)return toast('Sacola vazia.');if(txt(ped.nome,60).length<2)return toast('Informe seu nome.');
  if(!/^\d{10,13}$/.test(S.cfg.whats))return toast('A loja ainda não configurou o WhatsApp.');
  const L=[`*Novo pedido — ${S.cfg.loja}*`,`Cliente: ${txt(ped.nome,60)}`,`Entrega: ${txt(ped.end,120)||'não informado'}`,`Pagamento: ${ped.pag}`,'',...k.items.map((i,n)=>`${n+1}) ${i.p.nome} — Tam ${i.tam} — ${i.q}x ${brl(i.p.preco)} = ${brl(i.p.preco*i.q)}`),'',`Produtos: ${brl(k.sub)}`,`Frete (${k.f?k.f.nome:'-'}): ${brl(k.fr)}`,`*Total: ${brl(k.total)}*`];
  window.open('https://wa.me/'+S.cfg.whats+'?text='+encodeURIComponent(L.join('\n')),'_blank','noopener')}

/* ---------- Vendas ---------- */
V.vendas=()=>{const vs=S.vendas.filter(v=>(fPag==='Todos'||v.pag===fPag)&&within(v,fDias)&&match(v.cliente,itensTxt(v))).sort((a,b)=>b.data-a.data);
  const sel=(opts,cur,fn)=>h('select',{onchange:e=>fn(e.target.value)},opts.map(([v,l])=>h('option',{value:v,selected:String(v)===String(cur)?'selected':false},l)));
  return h('section',{},head('Vendas','Registre e acompanhe suas vendas.',sel([['Todos','Todos pagamentos'],...PAGS.map(p=>[p,p])],fPag,v=>{fPag=v;render()}),sel([[7,'Últimos 7 dias'],[30,'Últimos 30 dias'],[0,'Todo o período']],fDias,v=>{fDias=+v;render()}),h('button',{class:'btn',onclick:vendaForm},'+ Nova Venda')),
    table(['Data','Cliente','Produtos','Total','Pagamento','Ações'],vs.map(v=>[new Date(v.data).toLocaleDateString('pt-BR'),v.cliente||'—',itensTxt(v),brl(v.total),h('span',{class:'bd'+(v.pag==='Pix'?' ok':v.pag==='Cartão'?'':' wa')},v.pag),
      h('div',{class:'row'},h('button',{class:'lk',onclick:()=>comprovante(v)},'Comprovante'),h('button',{class:'lk',onclick:()=>form('Editar valor da venda',[{k:'t',label:'Total (R$)',mode:'decimal',val:v.total}],x=>{const t=num(x.t);if(t===null)return toast('Valor inválido.'),false;v.total=t;save();render()})},'Editar'),h('button',{class:'lk d',onclick:()=>confirmBox('Excluir esta venda?',()=>{S.vendas=S.vendas.filter(x=>x!==v);save();render()})},'Excluir'))]),'Nenhuma venda registrada neste filtro.'))};
function vendaForm(){const ps=S.prods.filter(p=>p.qtd>0);if(!ps.length)return toast('Cadastre um produto com estoque antes de registrar vendas.');
  form('Nova venda',[{k:'cli',label:'Cliente',val:''},{k:'pid',label:'Produto',type:'select',opts:ps.map(p=>[p.id,`${p.nome} — ${brl(p.preco)} (${p.qtd} em estoque)`])},{k:'tam',label:'Tamanho',val:''},{k:'qtd',label:'Quantidade',mode:'numeric',val:1},{k:'pag',label:'Pagamento',type:'select',opts:PAGS}],v=>{
    const p=S.prods.find(x=>x.id===v.pid),q=int(v.qtd);if(!p||q===null||q<1||q>p.qtd)return toast('Quantidade inválida ou acima do estoque.'),false;
    p.qtd-=q;S.vendas.push({id:uid(),data:Date.now(),cliente:txt(v.cli,80),pag:v.pag,total:r2(p.preco*q),itens:[{nome:p.nome,cat:p.cat,tam:txt(v.tam,6),qtd:q,preco:p.preco}]});save();render();toast('Venda registrada.')})}
const comprovante=v=>modal('Comprovante',h('div',{},h('p',{},'Data: '+new Date(v.data).toLocaleString('pt-BR')),h('p',{},'Cliente: '+(v.cliente||'—')),...v.itens.map(i=>h('p',{},`${i.qtd}x ${i.nome}${i.tam?' (Tam '+i.tam+')':''} — ${brl(i.preco*i.qtd)}`)),h('p',{},'Pagamento: '+v.pag),h('h3',{},'Total: '+brl(v.total))),c=>[h('button',{class:'btn',onclick:c},'Fechar')]);

/* ---------- Estoque ---------- */
V.estoque=()=>{const ps=S.prods.filter(p=>match(p.nome,p.cat));
  return h('section',{},head('Estoque','Controle as quantidades. O catálogo atualiza junto.',h('button',{class:'btn',onclick:()=>prodForm()},'+ Novo Produto')),
    table(['Produto','Categoria','Preço Unit.','Quantidade','Status','Ajuste Rápido','Ações'],ps.map(p=>[h('span',{},thumb(p),p.nome),p.cat,brl(p.preco),p.qtd,h('span',{class:'bd '+(p.qtd>3?'ok':'wa')},p.qtd>3?'Em estoque':'Estoque baixo'),
      h('div',{class:'row'},h('button',{class:'qb','aria-label':'Diminuir estoque',onclick:()=>{p.qtd=Math.max(0,p.qtd-1);save();render()}},'−'),h('button',{class:'qb','aria-label':'Aumentar estoque',onclick:()=>{p.qtd=Math.min(1e5,p.qtd+1);save();render()}},'+')),
      h('div',{class:'row'},h('button',{class:'lk',onclick:()=>prodForm(p)},'Editar'),h('button',{class:'lk d',onclick:()=>delProd(p)},'Excluir'))]),'Nenhum produto cadastrado. Clique em "+ Novo Produto".'))};

/* ---------- Clientes ---------- */
V.clientes=()=>{const cs=S.clis.filter(c=>match(c.nome,c.tel)),tc=c=>S.vendas.filter(v=>v.cliente.toLowerCase()===c.nome.toLowerCase()).reduce((a,v)=>a+v.total,0);
  return h('section',{},head('Clientes','Quem compra de você.',h('button',{class:'btn',onclick:()=>cliForm()},'+ Novo Cliente')),
    table(['Nome','Telefone','E-mail','Total de Compras','Detalhes'],cs.map(c=>[c.nome,c.tel||'—',c.email||'—',h('span',{class:'bd'},brl(tc(c))),
      h('div',{class:'row'},h('button',{class:'lk',onclick:()=>modal(c.nome,h('div',{},...S.vendas.filter(v=>v.cliente.toLowerCase()===c.nome.toLowerCase()).map(v=>h('p',{},`${new Date(v.data).toLocaleDateString('pt-BR')} — ${itensTxt(v)} — ${brl(v.total)}`)),h('p',{class:'mu'},'Total: '+brl(tc(c)))),cl=>[h('button',{class:'btn',onclick:cl},'Fechar')])},'Ver'),h('button',{class:'lk',onclick:()=>cliForm(c)},'Editar'),h('button',{class:'lk d',onclick:()=>confirmBox('Excluir cliente?',()=>{S.clis=S.clis.filter(x=>x!==c);save();render()})},'Excluir'))]),'Nenhum cliente cadastrado.'))};
function cliForm(c){const e=c||{};form(c?'Editar cliente':'Novo cliente',[{k:'nome',label:'Nome',val:e.nome},{k:'tel',label:'Telefone (com DDD)',mode:'tel',val:e.tel},{k:'email',label:'E-mail',type:'email',val:e.email}],v=>{
  const nome=txt(v.nome,80),tel=v.tel.replace(/\D/g,'');if(!nome)return toast('Informe o nome.'),false;if(tel&&(tel.length<10||tel.length>13))return toast('Telefone inválido.'),false;if(v.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))return toast('E-mail inválido.'),false;
  const o={id:e.id||uid(),nome,tel,email:txt(v.email,80)};c?Object.assign(c,o):S.clis.push(o);save();render()})}

/* ---------- Relatórios ---------- */
V.relatorios=()=>{const ms=[...Array(6)].map((_,i)=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-5+i);return d}),
    vals=ms.map(d=>S.vendas.filter(v=>{const x=new Date(v.data);return x.getMonth()===d.getMonth()&&x.getFullYear()===d.getFullYear()}).reduce((a,v)=>a+v.total,0)),
    cnt=(arr)=>{const m={};arr.forEach(([k,n])=>m[k]=(m[k]||0)+n);return Object.entries(m).sort((a,b)=>b[1]-a[1])[0]?.[0]||'—'},
    tk=S.vendas.length?S.vendas.reduce((a,v)=>a+v.total,0)/S.vendas.length:0,ind=(l,v)=>h('div',{class:'mm'},h('span',{class:'mu'},l),h('b',{class:'num'},v));
  return h('section',{},head('Relatórios','Desempenho calculado com os seus dados reais.',h('button',{class:'btn',onclick:()=>window.print()},'Exportar PDF')),
    h('div',{class:'g2'},h('div',{class:'card'},h('h2',{},'Faturamento mensal (últimos 6 meses)'),bars(vals,ms.map(d=>d.toLocaleDateString('pt-BR',{month:'short'}).replace('.','')))),
      h('div',{class:'card ind'},h('h2',{},'Indicadores Chave'),ind('Ticket Médio por Venda',brl(tk)),ind('Método Preferido',cnt(S.vendas.map(v=>[v.pag,1]))),ind('Produto Campeão',cnt(S.vendas.flatMap(v=>v.itens.map(i=>[i.nome,i.qtd])))))))};

/* ---------- Configurações ---------- */
V.config=()=>{const c=S.cfg,f=(l,v,a={})=>{const i=h('input',{value:v,maxlength:60,...a});return[h('label',{class:'f'},l,i),i]},
    [l1,iL]=f('Nome da Loja',c.loja),[l2,iV]=f('Nome da Vendedora',c.vend,{maxlength:40}),[l3,iW]=f('WhatsApp que recebe os pedidos (55 + DDD + número)',c.whats,{maxlength:13,inputmode:'numeric'}),[l4,iP]=f('Novo PIN (4 a 8 números) — deixe vazio para manter',' ',{type:'password',maxlength:8,inputmode:'numeric',autocomplete:'off'});iP.value='';
  const salvar=async()=>{const w=iW.value.replace(/\D/g,'');if(w&&!/^\d{10,13}$/.test(w))return toast('WhatsApp inválido.');c.loja=txt(iL.value,60)||'Minha Loja';c.vend=txt(iV.value,40)||'Ana';c.whats=w;
    if(iP.value){if(!/^\d{4,8}$/.test(iP.value))return toast('PIN deve ter 4 a 8 números.');c.pin=await sha(iP.value)}save();render();toast('Configurações salvas.')};
  return h('section',{},head('Configurações','Painel da dona da loja.'),
    h('div',{class:'g2'},h('div',{class:'card'},h('h2',{},'Loja e acesso'),h('br'),l1,l2,l3,l4,h('div',{class:'row'},h('button',{class:'btn',onclick:salvar},'Salvar'),c.pin&&h('button',{class:'btn ghost',onclick:()=>{c.pin='';save();render();toast('PIN removido.')}},'Remover PIN')),
      h('p',{class:'mu'},'O PIN evita alterações acidentais ou curiosas no navegador. Como o app é estático, ele não substitui login em servidor (veja AUDITORIA-SEGURANCA.md).')),
      h('div',{class:'card'},h('h2',{},'Fretes padrão'),h('br'),table(['Opção','Valor',''],c.fretes.map(x=>[x.nome,brl(x.valor),h('div',{class:'row'},h('button',{class:'lk',onclick:()=>freteForm(x)},'Editar'),h('button',{class:'lk d',onclick:()=>{c.fretes=c.fretes.filter(y=>y!==x);save();render()}},'Excluir'))]),'Nenhum frete cadastrado.'),h('br'),h('button',{class:'btn ghost',onclick:()=>freteForm()},'+ Novo frete'))),
    h('div',{class:'card'},h('h2',{},'Dados'),h('br'),h('div',{class:'row'},h('button',{class:'btn ghost',onclick:exportar},'Exportar backup JSON'),h('label',{class:'btn ghost'},'Importar backup',h('input',{type:'file',accept:'application/json',hidden:'hidden',onchange:importar})),
      h('button',{class:'btn ghost',onclick:()=>form('Começar do zero',[{k:'c',label:'Digite LIMPAR para apagar produtos, vendas e clientes'}],v=>{if(v.c!=='LIMPAR')return toast('Confirmação incorreta.'),false;const keep=S.cfg;S=def();S.cfg=keep;save();render()},'Apagar tudo')},'Limpar dados / Começar do zero'))))};
function freteForm(x){form(x?'Editar frete':'Novo frete',[{k:'n',label:'Nome (ex: Entrega local)',val:x&&x.nome},{k:'v',label:'Valor (R$)',mode:'decimal',val:x&&x.valor}],v=>{const n=txt(v.n,50),val=num(v.v,1e4);if(!n||val===null)return toast('Nome e valor válidos são obrigatórios.'),false;x?Object.assign(x,{nome:n,valor:val}):S.cfg.fretes.push({id:uid(),nome:n,valor:val});save();render()})}
function exportar(){const b=new Blob([JSON.stringify({...S,cfg:{...S.cfg,pin:''}},null,1)],{type:'application/json'}),a=h('a',{href:URL.createObjectURL(b),download:'vendomais-backup.json'});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1e3)}
function importar(e){const fl=e.target.files[0];if(!fl)return;if(fl.size>5e6)return toast('Arquivo grande demais.');const r=new FileReader();
  r.onload=()=>{try{const n=norm(JSON.parse(r.result));n.cfg.pin=S.cfg.pin;S=n;save();render();toast('Backup importado.')}catch{toast('Arquivo de backup inválido.')}};r.readAsText(fl)}

V.suporte=()=>h('section',{},head('Suporte'),h('div',{class:'card'},h('p',{},'Seus dados ficam apenas neste navegador. Faça backup em Configurações antes de trocar de aparelho ou limpar o navegador.'),h('p',{},'Compartilhe com as clientes o link do site; elas verão somente o catálogo.')));

/* ---------- eventos globais ---------- */
$('#q').addEventListener('input',e=>{q=txt(e.target.value,60);if(view==='dashboard'||view==='config'||view==='relatorios'||view==='suporte')view='catalogo';render()});
$('#modeBtn').onclick=toggleMode;$('#acc').onclick=()=>admin&&go('config');
$('#burger').onclick=()=>$('#sb').classList.toggle('open');
$('#cartBtn').onclick=()=>$('#cart').classList.add('open');
render();
