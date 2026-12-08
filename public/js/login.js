import { sb, $, $$, esc, SEGMENTOS, LOGO, registrarPWA, configurado, pixel } from './core.js';

registrarPWA();
$('#logo').innerHTML = LOGO;
const msg = (t, tipo = 'erro') => { const m = $('#msg'); m.textContent = t; m.className = `msg ${tipo}`; };
const params = new URLSearchParams(location.search);
if (['essencial', 'profissional'].includes(params.get('plano'))) $('#c-plano').value = params.get('plano');
if (['mensal', 'anual'].includes(params.get('ciclo'))) localStorage.setItem('marcai_ciclo', params.get('ciclo'));
pixel();

// segmentos
$('#segmentos').innerHTML = Object.entries(SEGMENTOS).map(([k, s], i) =>
  `<label><input type="radio" name="segmento" value="${k}" ${i === 0 ? 'checked' : ''}><span>${s.ic}</span>${esc(s.nome.split(' /')[0])}</label>`).join('');

function aba(nome) {
  $$('.abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === nome));
  $('#f-entrar').classList.toggle('oculto', nome !== 'entrar');
  $('#f-criar').classList.toggle('oculto', nome !== 'criar');
  msg('');
}
$$('.abas button').forEach((b) => (b.onclick = () => aba(b.dataset.aba)));
if (params.has('criar') || params.has('plano')) aba('criar');

// já está logado? vai direto para o app
const { data: { session } } = await sb.auth.getSession();
if (session && !location.hash.includes('type=recovery')) location.replace('/app.html');

sb.auth.onAuthStateChange((evento) => {
  if (evento === 'PASSWORD_RECOVERY') {
    $('.abas').classList.add('oculto');
    $('#f-entrar').classList.add('oculto');
    $('#f-criar').classList.add('oculto');
    $('#f-nova-senha').classList.remove('oculto');
  }
});

function ocupado(form, sim) {
  const b = $('button[type=submit]', form);
  b.disabled = sim;
  b.dataset.txt = b.dataset.txt || b.textContent;
  b.textContent = sim ? 'Aguarde…' : b.dataset.txt;
}

$('#f-entrar').onsubmit = async (e) => {
  e.preventDefault();
  if (!configurado) return msg('O sistema ainda não foi configurado (config.js).');
  const f = e.target;
  if (!f.reportValidity()) return;
  ocupado(f, true);
  const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value });
  ocupado(f, false);
  if (error) return msg(error.message.includes('Invalid') ? 'E-mail ou senha incorretos.' :
    error.message.includes('confirm') ? 'Confirme seu e-mail pelo link que enviamos antes de entrar.' : error.message);
  location.replace('/app.html');
};

$('#f-criar').onsubmit = async (e) => {
  e.preventDefault();
  if (!configurado) return msg('O sistema ainda não foi configurado (config.js).');
  const f = e.target;
  if (!f.reportValidity()) return;
  ocupado(f, true);
  const dados = {
    negocio: f.negocio.value.trim(), nome: f.nome.value.trim(), telefone: f.telefone.value.trim(),
    segmento: f.segmento.value, plano: f.plano.value,
  };
  const { data, error } = await sb.auth.signUp({
    email: f.email.value.trim(), password: f.senha.value,
    options: { data: dados, emailRedirectTo: location.origin + '/app.html' },
  });
  if (error) { ocupado(f, false); return msg(error.message.includes('registered') ? 'Este e-mail já tem conta. Use "Entrar".' : error.message); }
  localStorage.setItem('marcai_cadastro', JSON.stringify(dados));
  const valorPlano = dados.plano === 'profissional' ? 59.9 : 39.9;
  pixel('CompleteRegistration', { content_name: 'Marcaí ' + dados.plano, value: 0, currency: 'BRL' });
  pixel('StartTrial', { value: valorPlano, currency: 'BRL', predicted_ltv: valorPlano * 12 });
  if (!data.session) { ocupado(f, false); return msg('Conta criada! Abra o link que enviamos para o seu e-mail para ativar.', 'ok'); }
  const { error: e2 } = await sb.rpc('criar_negocio', {
    p_nome: dados.negocio, p_segmento: dados.segmento, p_telefone: dados.telefone, p_plano: dados.plano, p_dono: dados.nome,
  });
  if (e2) { ocupado(f, false); return msg(e2.message); }
  localStorage.removeItem('marcai_cadastro');
  setTimeout(() => location.replace('/app.html?bemvindo=1'), 400); // dá tempo do Pixel enviar
};

$('#esqueci').onclick = async (e) => {
  e.preventDefault();
  const email = $('#e-email').value.trim();
  if (!email.includes('@')) return msg('Digite seu e-mail acima e toque de novo em "Esqueci minha senha".');
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/index.html' });
  msg(error ? error.message : 'Enviamos um link para criar uma nova senha. Confira seu e-mail.', error ? 'erro' : 'ok');
};

$('#f-nova-senha').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const { error } = await sb.auth.updateUser({ password: f.senha.value });
  if (error) return msg(error.message);
  location.replace('/app.html');
};
