import { sb, loginDona } from '../shared/supabase-client.js';

const $ = selector => document.querySelector(selector);
const form = $('#ownerLogin');
const email = $('#email');
const password = $('#password');
const submit = $('#submit');
const message = $('#message');

function showMessage(text, type = 'error') {
  message.textContent = text;
  message.className = 'message ' + type;
  message.hidden = !text;
}

function setBusy(busy) {
  submit.disabled = busy;
  submit.querySelector('span').textContent = busy ? 'Verificando acesso…' : 'Entrar no painel';
}

function safeDestination() {
  const next = new URLSearchParams(location.search).get('next');
  // Aceita somente caminhos locais, sem protocolo, barras duplas ou caracteres especiais.
  if (next && /^\/(?!\/)[a-zA-Z0-9_./-]*$/.test(next)) return next;
  return '/';
}

$('.toggle-password').addEventListener('click', event => {
  const button = event.currentTarget;
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', visible ? 'Ocultar senha' : 'Mostrar senha');
});

$('#forgot').addEventListener('click', async () => {
  const value = email.value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    showMessage('Digite seu e-mail administrativo acima para receber o link de recuperação.');
    email.focus();
    return;
  }

  $('#forgot').disabled = true;
  try {
    const { error } = await sb.auth.resetPasswordForEmail(value, {
      redirectTo: location.origin + '/Login/login.html'
    });
    if (error) throw error;
    showMessage('Se esse e-mail estiver cadastrado, você receberá as instruções para redefinir a senha.', 'success');
  } catch (error) {
    console.error(error);
    showMessage('Não foi possível solicitar a recuperação agora. Tente novamente.');
  } finally {
    $('#forgot').disabled = false;
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const userEmail = email.value.trim().toLowerCase();
  const userPassword = password.value;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail) || !userPassword) {
    showMessage('Informe um e-mail válido e sua senha.');
    return;
  }

  setBusy(true);
  showMessage('');

  try {
    await loginDona(userEmail, userPassword);
    location.replace(safeDestination());
  } catch (error) {
    console.error(error);
    showMessage(error.message || 'Não foi possível validar seu acesso.');
    setBusy(false);
  }
});

// Se já existe uma sessão, só encaminha quem realmente é administrador.
try {
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  if (data.session) {
    const { verificarSessaoAdmin } = await import('../shared/supabase-client.js');
    if (await verificarSessaoAdmin()) location.replace(safeDestination());
    else await sb.auth.signOut();
  }
} catch (error) {
  console.error('Falha ao verificar sessão:', error);
}
