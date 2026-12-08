// Painel do Marcaí: carrega o negócio, monta o menu e troca de tela pelo endereço (#agenda, #clientes...).
import { sb, $, $$, esc, moeda, hojeISO, horaTxt, dataBR, telBR, toast, svg, LOGO, CFG, registrarPWA, linkWhats, iniciais, STATUS, erroAmigavel } from './core.js';
import { S, carregarNegocio, carregarApoio, seg, ehPro, linkAgendamento, tela } from './estado.js';
import { telaAgenda, abrirAgendamento } from './agenda.js';
import { telaClientes, telaServicos, telaProfissionais } from './cadastros.js';
import { telaFinanceiro } from './financeiro.js';
import { telaWhatsapp } from './whatsapp.js';
import { telaAssinatura, telaConfig } from './conta.js';

registrarPWA();
$('#logo').innerHTML = LOGO;
$('#logo2').innerHTML = LOGO;
$('#btn-suporte').href = linkWhats(CFG.WHATSAPP_SUPORTE || '', 'Olá! Preciso de ajuda com o Marcaí.');

const MENU = [
  ['inicio', 'Início'], ['agenda', 'Agenda'], ['clientes', 'Clientes'], ['servicos', 'Serviços'],
  ['profissionais', 'Profissionais'], ['financeiro', 'Financeiro'], ['whatsapp', 'WhatsApp'],
  ['assinatura', 'Assinatura'], ['config', 'Configurações'],
];
const MOVEL = [['inicio', 'Início'], ['agenda', 'Agenda'], ['clientes', 'Clientes'], ['financeiro', 'Caixa'], ['mais', 'Mais']];
const TELAS = {
  inicio: telaInicio, agenda: telaAgenda, clientes: telaClientes, servicos: telaServicos,
  profissionais: telaProfissionais, financeiro: telaFinanceiro, whatsapp: telaWhatsapp,
  assinatura: telaAssinatura, config: telaConfig, mais: telaMais,
};

// ------------------------------------------------------------ início da sessão
const { data: { session } } = await sb.auth.getSession();
if (!session) location.replace('/index.html');
S.user = session.user;

try {
  let neg = await carregarNegocio();
  if (!neg) {
    // conta criada com confirmação de e-mail: termina o cadastro agora
    const meta = { ...(S.user.user_metadata || {}), ...JSON.parse(localStorage.getItem('marcai_cadastro') || '{}') };
    const { error } = await sb.rpc('criar_negocio', {
      p_nome: meta.negocio || 'Meu negócio', p_segmento: meta.segmento || 'salao', p_telefone: meta.telefone || '',
      p_plano: meta.plano || 'essencial', p_dono: meta.nome || '',
    });
    if (error) throw error;
    localStorage.removeItem('marcai_cadastro');
    neg = await carregarNegocio();
  }
  await carregarApoio();
} catch (e) {
  tela().innerHTML = `<div class="card bloqueio"><h2>Não foi possível abrir sua conta</h2><p class="suave">${esc(erroAmigavel(e))}</p>
    <button class="btn" onclick="location.reload()">Tentar de novo</button></div>`;
  throw e;
}

mostrarNome();
$('#menu').innerHTML = MENU.map(([k, t]) =>
  `<a href="#${k}" data-k="${k}">${svg(k)}${t}</a>`).join('');
$('#barra-movel').innerHTML = MOVEL.map(([k, t]) => `<a href="#${k}" data-k="${k}">${svg(k)}${t}</a>`).join('');
$('#btn-sair').onclick = async () => { await sb.auth.signOut(); location.replace('/index.html'); };

// Botão de instalar (Android/Chrome); no iPhone mostramos a instrução na tela "Mais"
let pedidoInstalar = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedidoInstalar = e; $('#btn-instalar').classList.remove('oculto'); });
$('#btn-instalar').onclick = async () => { if (!pedidoInstalar) return; pedidoInstalar.prompt(); pedidoInstalar = null; $('#btn-instalar').classList.add('oculto'); };
window.marcaiInstalar = () => (pedidoInstalar ? $('#btn-instalar').click() : instrucoesInstalar());

function instrucoesInstalar() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  toast(ios ? 'No iPhone: toque em Compartilhar (□↑) e depois em "Adicionar à Tela de Início".'
    : 'No menu do navegador (⋮), toque em "Instalar app" ou "Adicionar à tela inicial".');
}

// ------------------------------------------------------------ faixa de assinatura
function faixa() {
  const n = S.neg;
  let h = '';
  if (!S.liberado) {
    const apaga = n.bloqueado_em ? Math.max(0, 30 - Math.floor((Date.now() - new Date(n.bloqueado_em)) / 864e5)) : 30;
    h = `<div class="faixa atraso"><span>🔒 Sua conta está bloqueada. Seus dados ficam guardados por mais <b>${apaga} dias</b>; depois disso são apagados.</span>
      <a class="btn peq" href="#assinatura">Regularizar agora</a></div>`;
  } else if (n.status === 'teste') {
    const dias = Math.max(0, Math.ceil((new Date(n.teste_ate) - Date.now()) / 864e5));
    h = `<div class="faixa teste"><span>🎁 Teste grátis: ${dias === 0 ? 'termina hoje' : `faltam <b>${dias} dia${dias > 1 ? 's' : ''}</b>`}. Assine para não perder o acesso.</span>
      <a class="btn peq acento" href="#assinatura">Assinar</a></div>`;
  } else if (n.status === 'atrasado') {
    h = `<div class="faixa atraso"><span>⚠️ Sua mensalidade venceu em ${dataBR(n.pago_ate)}. Pague para evitar o bloqueio.</span>
      <a class="btn peq" href="#assinatura">Pagar agora</a></div>`;
  } else if (['ativo', 'cancelado'].includes(n.status) && n.pago_ate && n.pg_forma !== 'auto') {
    const dias = Math.ceil((new Date(n.pago_ate + 'T23:59:59') - Date.now()) / 864e5);
    if (dias <= 5) h = `<div class="faixa teste"><span>📅 Sua assinatura vence ${dias <= 0 ? 'hoje' : `em <b>${dias} dia${dias > 1 ? 's' : ''}</b>`} (${dataBR(n.pago_ate)}). Renove para não perder o acesso.</span>
      <a class="btn peq acento" href="#assinatura">Renovar</a></div>`;
  }
  $('#faixa').innerHTML = h;
}

// ------------------------------------------------------------ roteador
async function navegar() {
  const k = (location.hash.slice(1) || 'inicio').split('?')[0];
  const fn = TELAS[k] || telaInicio;
  $$('#menu a, #barra-movel a').forEach((a) => a.classList.toggle('ativo', a.dataset.k === k ||
    (a.dataset.k === 'mais' && ['servicos', 'profissionais', 'whatsapp', 'assinatura', 'config', 'mais'].includes(k))));
  faixa();
  window.scrollTo(0, 0);
  try { await fn(); } catch (e) { console.error(e); tela().innerHTML = `<div class="card vazio">${esc(erroAmigavel(e))}</div>`; }
}
window.addEventListener('hashchange', navegar);
function mostrarNome() {
  $('#negocio-nome').innerHTML = `${S.neg.logo ? `<img src="${esc(S.neg.logo)}" alt="">` : ''}<span>${esc(S.neg.nome)}</span>`;
}
window.marcaiRecarregar = async () => { await carregarNegocio(); await carregarApoio(); mostrarNome(); navegar(); };
navegar();
if (new URLSearchParams(location.search).has('bemvindo')) {
  toast(`Bem-vindo ao Marcaí! Seus 7 dias grátis começaram. 🎉`);
  history.replaceState(null, '', '/app.html' + location.hash);
}

// ------------------------------------------------------------ tela INÍCIO
async function telaInicio() {
  const hoje = hojeISO();
  const ini = new Date(hoje + 'T00:00:00'), fim = new Date(hoje + 'T23:59:59');
  const mesIni = hoje.slice(0, 8) + '01';
  const [ag, lanc, cli, prox] = await Promise.all([
    sb.from('agendamentos').select('*, clientes(nome,telefone), servicos(nome)').gte('inicio', ini.toISOString()).lte('inicio', fim.toISOString())
      .neq('status', 'cancelado').order('inicio'),
    sb.from('lancamentos').select('tipo,valor,data,pago').gte('data', mesIni).eq('pago', true),
    sb.from('clientes').select('id', { count: 'exact', head: true }),
    sb.from('agendamentos').select('id', { count: 'exact', head: true }).gte('inicio', new Date().toISOString()).in('status', ['agendado', 'confirmado']),
  ]);
  const ags = ag.data || [];
  const ent = (lanc.data || []).filter((l) => l.tipo === 'entrada');
  const hojeFat = ent.filter((l) => l.data === hoje).reduce((s, l) => s + Number(l.valor), 0);
  const mesFat = ent.reduce((s, l) => s + Number(l.valor), 0);
  const previsto = ags.filter((a) => a.status !== 'faltou').reduce((s, a) => s + Number(a.preco), 0);
  const primeiroNome = (S.user.user_metadata?.nome || '').split(' ')[0];
  const hora = new Date().getHours();
  const saud = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';

  const passos = [
    [!!localStorage.getItem('marcai_srv_' + S.neg.id), 'Revise seus serviços e preços', '#servicos'],
    [S.profs.length > 1 || !!localStorage.getItem('marcai_prof_' + S.neg.id), 'Cadastre os profissionais da equipe', '#profissionais'],
    [!!S.neg.horario?.ajustado, 'Ajuste o horário de funcionamento', '#config'],
    [!!localStorage.getItem('marcai_link_' + S.neg.id), 'Divulgue seu link de agendamento', '#config'],
  ];
  const faltam = passos.filter((p) => !p[0]).length;

  tela().innerHTML = `
    <div class="topo"><div><h1>${saud}${primeiroNome ? ', ' + esc(primeiroNome) : ''}! 👋</h1>
      <p class="suave" style="margin:0">${esc(new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }))}</p></div>
      <div class="acoes"><button class="btn" id="novo">+ Novo agendamento</button></div></div>
    <div class="grade">
      <div class="card kpi"><div class="rot">Agendamentos hoje</div><div class="val">${ags.length}</div><div class="det">${prox.count || 0} próximos no total</div></div>
      <div class="card kpi"><div class="rot">Faturado hoje</div><div class="val">${moeda(hojeFat)}</div><div class="det">Previsto no dia: ${moeda(previsto)}</div></div>
      <div class="card kpi"><div class="rot">Faturado no mês</div><div class="val">${moeda(mesFat)}</div><div class="det">${ent.length} recebimentos</div></div>
      <div class="card kpi"><div class="rot">${esc(seg().cliente)}s cadastrados</div><div class="val">${cli.count || 0}</div><div class="det"><a href="#clientes">Ver todos</a></div></div>
    </div>
    <div class="grade2 secao">
      <div class="card"><div class="topo" style="margin-bottom:6px"><h2>Agenda de hoje</h2><a href="#agenda" class="btn sec peq">Abrir agenda</a></div>
        <div class="lista" id="lista-hoje">${ags.length ? '' : '<p class="vazio">Nenhum horário marcado para hoje.</p>'}</div></div>
      <div>
        <div class="card"><h2>Seu link de agendamento</h2>
          <p class="suave peq">Coloque na bio do Instagram e mande no WhatsApp. O cliente escolhe o serviço e o horário sozinho.</p>
          <div class="copiar"><input readonly value="${esc(linkAgendamento())}" id="link-ag"><button class="btn" id="copiar">Copiar</button></div>
          <div class="acoes mt"><a class="btn zap peq" target="_blank" href="${linkWhats('', 'Agende seu horário comigo pelo link: ' + linkAgendamento())}">Enviar no WhatsApp</a>
          <a class="btn contorno peq" target="_blank" href="${esc(linkAgendamento())}">Ver como o cliente vê</a></div></div>
        ${faltam ? `<div class="card mt"><h2>Primeiros passos</h2><ol class="passos mt">${passos.map(([ok, t, h]) =>
          `<li class="${ok ? 'feito' : ''}"><a href="${h}">${t}</a></li>`).join('')}</ol>
          <p class="peq suave">Quer o app na tela do celular? <a href="#" id="instalar">Instalar o Marcaí</a></p></div>` : ''}
      </div>
    </div>`;

  $('#lista-hoje').insertAdjacentHTML('beforeend', ags.map((a) => `
    <div class="item clicavel" data-id="${a.id}">
      <span class="hora-badge">${horaTxt(a.inicio)}</span>
      <div class="principal"><b>${esc(a.clientes?.nome || 'Sem nome')}</b><small>${esc(a.servicos?.nome || '')}</small></div>
      <span class="tag ${a.status}">${STATUS[a.status]}</span>
    </div>`).join(''));
  $$('#lista-hoje .item').forEach((el) => (el.onclick = async () => { if (await abrirAgendamento(el.dataset.id)) telaInicio(); }));
  $('#novo').onclick = async () => { if (await abrirAgendamento(null, { data: hoje })) telaInicio(); };
  $('#copiar').onclick = async () => {
    await navigator.clipboard.writeText(linkAgendamento()).catch(() => $('#link-ag').select());
    localStorage.setItem('marcai_link_' + S.neg.id, '1');
    toast('Link copiado! Cole na bio do Instagram e no WhatsApp.');
  };
  $('#instalar')?.addEventListener('click', (e) => { e.preventDefault(); window.marcaiInstalar(); });
}

// ------------------------------------------------------------ tela MAIS (celular)
function telaMais() {
  tela().innerHTML = `<h1>Menu</h1><div class="card lista mt">${MENU.filter(([k]) => !['inicio'].includes(k)).map(([k, t]) =>
    `<a class="item clicavel" href="#${k}" style="text-decoration:none;color:inherit">${svg(k, 'ic')}<div class="principal"><b>${t}</b></div>›</a>`).join('')}
    <a class="item clicavel" href="#" id="m-instalar" style="text-decoration:none;color:inherit">📲<div class="principal"><b>Instalar app no celular</b></div>›</a>
    <a class="item clicavel" target="_blank" href="${$('#btn-suporte').href}" style="text-decoration:none;color:inherit">💬<div class="principal"><b>Falar com o suporte</b></div>›</a>
    <a class="item clicavel" href="#" id="m-sair" style="text-decoration:none;color:inherit">🚪<div class="principal"><b>Sair</b></div>›</a></div>`;
  $$('#tela .ic').forEach((i) => { i.style.width = '20px'; i.style.height = '20px'; });
  $('#m-instalar').onclick = (e) => { e.preventDefault(); window.marcaiInstalar(); };
  $('#m-sair').onclick = (e) => { e.preventDefault(); $('#btn-sair').click(); };
}

export { telBR, iniciais };
