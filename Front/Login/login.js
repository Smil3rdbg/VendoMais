/* VendoMais — lógica da tela de login. Textos entram só por textContent (anti-XSS).
   A autenticação real é do Supabase Auth; o bloqueio de tentativas aqui é apenas conforto de uso. */
const $ = s => document.querySelector(s);
const FORMS = { login: '#fLogin', cad: '#fCad', reset: '#fReset', nova: '#fNova' };
const TITULOS = { login: 'Bem-vinda de volta', cad: 'Crie sua conta', reset: 'Recuperar senha', nova: 'Nova senha' };

function msg(t, tipo = 'err') { const m = $('#msg'); m.textContent = t || ''; m.className = 'msg ' + tipo; }
function show(nome) {
  Object.entries(FORMS).forEach(([k, s]) => { $(s).hidden = k !== nome; });
  $('#tabs').hidden = nome === 'reset' || nome === 'nova';
  $('#tabLogin').setAttribute('aria-selected', nome === 'login');
  $('#tabCad').setAttribute('aria-selected', nome === 'cad');
  $('#titulo').textContent = TITULOS[nome]; msg('');
  $(FORMS[nome]).querySelector('input')?.focus();
}
function busy(form, on) {
  const b = form.querySelector('.btn'); if (!b.dataset.t) b.dataset.t = b.textContent;
  b.disabled = on; b.textContent = on ? 'Aguarde…' : b.dataset.t;
}
// Só aceita destinos locais simples (ex.: ?next=index.html). Evita open redirect.
const destino = () => { const n = new URLSearchParams(location.search).get('next'); return n && /^[a-z0-9_-]+\.html$/i.test(n) ? n : 'index.html'; };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Mostrar/ocultar senha
document.querySelectorAll('.eye').forEach(b => b.addEventListener('click', () => {
  const i = document.getElementById(b.dataset.for), ver = i.type === 'password';
  i.type = ver ? 'text' : 'password'; b.setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha');
}));
$('#tabLogin').onclick = () => show('login');
$('#tabCad').onclick = () => show('cad');
$('#goReset').onclick = () => { show('reset'); $('#rEmail').value = $('#lEmail').value; };
$('#backLogin').onclick = () => show('login');

// Carrega a integração; se config.js faltar, avisa em vez de quebrar a página.
let api;
try { api = await import('./supabase-client.js'); }
catch (e) { console.error(e); msg('Sistema de login não configurado. Crie o arquivo config.js (veja GUIA-ATIVACAO.md).'); document.querySelectorAll('form .btn').forEach(b => { b.disabled = true; }); }

if (api) {
  const recuperando = /type=recovery/.test(location.hash);
  api.sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') show('nova'); });
  if (recuperando) show('nova');
  else { const { data } = await api.sb.auth.getSession(); if (data.session) location.replace(destino()); }

  let falhas = 0, bloqueadoAte = 0;
  $('#fLogin').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.currentTarget;
    const seg = Math.ceil((bloqueadoAte - Date.now()) / 1000);
    if (seg > 0) return msg(`Muitas tentativas. Aguarde ${seg}s e tente novamente.`);
    if (!EMAIL.test($('#lEmail').value.trim()) || !$('#lSenha').value) return msg('Informe e-mail e senha.');
    busy(f, true);
    try { await api.loginUsuario($('#lEmail').value, $('#lSenha').value); location.replace(destino()); }
    catch (err) {
      if (++falhas >= 5) { bloqueadoAte = Date.now() + 30000 * Math.min(falhas - 4, 10); }
      msg(err.message); busy(f, false);
    }
  });

  $('#fCad').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.currentTarget;
    if (!$('#cNome').value.trim()) return msg('Informe seu nome.');
    if (!EMAIL.test($('#cEmail').value.trim())) return msg('E-mail inválido.');
    if ($('#cSenha').value.length < 8) return msg('A senha deve ter pelo menos 8 caracteres.');
    if ($('#cSenha').value !== $('#cSenha2').value) return msg('As senhas não conferem.');
    if (!$('#cLgpd').checked) return msg('Aceite o tratamento de dados para criar a conta.');
    busy(f, true);
    try {
      const r = await api.cadastrarCliente({ nome: $('#cNome').value, email: $('#cEmail').value, senha: $('#cSenha').value });
      if (r.precisaConfirmarEmail) { f.reset(); show('login'); msg('Conta criada! Enviamos um e-mail de confirmação. Confirme e depois entre.', 'ok'); }
      else location.replace(destino());
    } catch (err) { msg(err.message); }
    busy(f, false);
  });

  $('#fReset').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.currentTarget, em = $('#rEmail').value.trim().toLowerCase();
    if (!EMAIL.test(em)) return msg('Informe um e-mail válido.');
    busy(f, true);
    await api.sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname }).catch(() => {});
    msg('Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha.', 'ok'); busy(f, false);
  });

  $('#fNova').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.currentTarget, s = $('#nSenha').value;
    if (s.length < 8 || s.length > 72) return msg('A senha deve ter de 8 a 72 caracteres.');
    busy(f, true);
    const { error } = await api.sb.auth.updateUser({ password: s });
    if (error) { msg('Não foi possível salvar a nova senha. Peça um novo link.'); busy(f, false); return; }
    msg('Senha alterada! Redirecionando…', 'ok'); setTimeout(() => location.replace(destino()), 1200);
  });
}
