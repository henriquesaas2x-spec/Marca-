// Página pública: o cliente escolhe serviço, profissional, dia e horário e agenda sozinho.
import { sb, $, $$, esc, moeda, hojeISO, somaDias, horariosLivres, linkWhats, iniciais, dataBR, LOGO, CFG } from './core.js';

const slug = new URLSearchParams(location.search).get('n') || '';
const box = $('#pub');
const est = { servico: null, prof: null, dia: null, hora: null };

const { data: N, error } = await sb.rpc('negocio_publico', { p_slug: slug });
if (error || !N) {
  box.innerHTML = '<div class="card sucesso"><div class="ic-grande">🔎</div><h2>Página não encontrada</h2><p class="suave">Confira o link com o estabelecimento.</p></div>';
} else if (N.indisponivel) {
  box.innerHTML = `<div class="card sucesso"><div class="ic-grande">📅</div><h2>${esc(N.nome)}</h2><p class="suave">O agendamento online está indisponível no momento. Entre em contato direto com o estabelecimento.</p></div>`;
} else {
  document.title = `Agendar — ${N.nome}`;
  document.documentElement.style.setProperty('--cor', N.cor || '#0f9d8a');
  document.querySelector('meta[name=theme-color]').content = N.cor || '#0f9d8a';
  iniciar();
}

function iniciar() {
  const ehPet = N.segmento === 'petshop';
  box.innerHTML = `
    <div class="pub-topo">${N.logo ? `<div class="avatar com-logo"><img src="${esc(N.logo)}" alt="${esc(N.nome)}"></div>` : `<div class="avatar" style="background:${esc(N.cor)}">${esc(iniciais(N.nome))}</div>`}
      <h1>${esc(N.nome)}</h1><p class="suave" style="margin:0">${esc(N.endereco || '')}</p></div>
    ${N.fidelidade ? `<p class="fid-pub">🎁 <b>Cartão fidelidade:</b> a cada ${esc(N.fidelidade.meta)} atendimentos você ganha <b>${esc(N.fidelidade.premio)}</b>.</p>` : ''}
    <div class="card pub-passo"><h3><span class="n">1</span> Escolha o serviço</h3><div class="opcoes" id="o-serv">${N.servicos.map((s) => `
      <div class="opcao" data-id="${s.id}"><div><b>${esc(s.nome)}</b><br><small class="suave">${s.duracao} min</small></div><b>${Number(s.preco) ? moeda(s.preco) : ''}</b></div>`).join('')
      || '<p class="suave">Nenhum serviço disponível online.</p>'}</div></div>
    <div class="card pub-passo oculto" id="p-prof"><h3><span class="n">2</span> Com quem?</h3><div class="opcoes" id="o-prof"></div></div>
    <div class="card pub-passo oculto" id="p-dia"><h3><span class="n">3</span> Escolha o dia</h3><div class="dias-pub" id="o-dia"></div>
      <h3 class="mt"><span class="n">4</span> Horário</h3><div class="horas-pub" id="o-hora"><p class="suave">Escolha um dia.</p></div></div>
    <form class="card pub-passo oculto" id="p-dados"><h3><span class="n">5</span> Seus dados</h3>
      <label>Seu nome</label><input name="nome" required autocomplete="name">
      <label>WhatsApp</label><input name="telefone" required inputmode="tel" placeholder="(00) 00000-0000" autocomplete="tel">
      ${ehPet ? '<label>Nome do pet</label><input name="pet" required>' : ''}
      <label>Observação (opcional)</label><input name="obs" maxlength="300">
      <div class="faixa info mt" id="resumo"></div>
      <button class="btn bloco" type="submit" id="confirmar">Confirmar agendamento</button>
      <p class="msg" id="msg"></p></form>
    <p class="pub-rodape">Agendamento online por <a href="${esc(CFG.SITE_VENDAS || '#')}" target="_blank">Marcaí</a></p>`;

  $$('#o-serv .opcao').forEach((el) => (el.onclick = () => {
    est.servico = N.servicos.find((s) => s.id === el.dataset.id);
    $$('#o-serv .opcao').forEach((x) => x.classList.toggle('sel', x === el));
    mostrarProfs();
  }));
}

function mostrarProfs() {
  $('#p-prof').classList.remove('oculto');
  const ops = N.profissionais.length > 1 ? [{ id: '', nome: 'Qualquer profissional disponível' }, ...N.profissionais] : N.profissionais;
  $('#o-prof').innerHTML = ops.map((p) => `<div class="opcao" data-id="${p.id}"><b>${esc(p.nome)}</b></div>`).join('');
  $$('#o-prof .opcao').forEach((el) => (el.onclick = () => {
    est.prof = el.dataset.id || null;
    $$('#o-prof .opcao').forEach((x) => x.classList.toggle('sel', x === el));
    mostrarDias();
  }));
  if (ops.length === 1) $('#o-prof .opcao').click();
  $('#p-prof').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function mostrarDias() {
  $('#p-dia').classList.remove('oculto');
  const h = N.horario;
  const total = Number(h.agenda_dias) || 30;
  const hoje = hojeISO();
  let html = '';
  for (let i = 0; i < total; i++) {
    const d = somaDias(hoje, i);
    const dt = new Date(d + 'T12:00:00');
    const aberto = (h.dias || []).includes(dt.getDay());
    html += `<div class="dia-pub ${aberto ? '' : 'off'}" data-d="${d}"><small>${dt.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</small>
      <b>${dt.getDate()}</b><small>${dt.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small></div>`;
  }
  $('#o-dia').innerHTML = html;
  $$('#o-dia .dia-pub:not(.off)').forEach((el) => (el.onclick = () => {
    est.dia = el.dataset.d;
    $$('#o-dia .dia-pub').forEach((x) => x.classList.toggle('sel', x === el));
    mostrarHoras();
  }));
  $('#o-hora').innerHTML = '<p class="suave">Escolha um dia.</p>';
  $('#p-dia').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function mostrarHoras() {
  $('#o-hora').innerHTML = '<p class="suave">Buscando horários…</p>';
  const { data } = await sb.rpc('horarios_ocupados', { p_slug: slug, p_dia: est.dia });
  const ocup = data || [];
  const profs = est.prof ? [est.prof] : N.profissionais.map((p) => p.id);
  const mapa = {}; // hora -> primeiro profissional livre
  profs.forEach((pid) => {
    horariosLivres({ horario: N.horario, dataISO: est.dia, duracao: est.servico.duracao, ocupados: ocup, profissionalId: pid })
      .forEach((hr) => { if (!mapa[hr]) mapa[hr] = pid; });
  });
  const horas = Object.keys(mapa).sort();
  $('#o-hora').innerHTML = horas.length ? horas.map((hr) => `<div class="hora-pub" data-h="${hr}">${hr}</div>`).join('')
    : '<p class="suave">Sem horários livres neste dia. Tente outro dia.</p>';
  $$('#o-hora .hora-pub').forEach((el) => (el.onclick = () => {
    est.hora = el.dataset.h;
    est.profEscolhido = mapa[est.hora];
    $$('#o-hora .hora-pub').forEach((x) => x.classList.toggle('sel', x === el));
    const pNome = N.profissionais.find((p) => p.id === est.profEscolhido)?.nome || '';
    $('#p-dados').classList.remove('oculto');
    $('#resumo').innerHTML = `<span>📅 ${esc(est.servico.nome)} · ${dataBR(est.dia)} às ${est.hora}${pNome ? ' com ' + esc(pNome) : ''}</span>`;
    $('#p-dados').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
}

$('#pub').addEventListener('submit', async (e) => {
  if (e.target.id !== 'p-dados') return;
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const b = $('#confirmar'); b.disabled = true; b.textContent = 'Agendando…';
  const inicio = new Date(`${est.dia}T${est.hora}:00`);
  const { data, error } = await sb.rpc('agendar_publico', {
    p_slug: slug, p_servico: est.servico.id, p_profissional: est.profEscolhido, p_inicio: inicio.toISOString(),
    p_nome: f.nome.value, p_telefone: f.telefone.value, p_pet: f.pet?.value || null, p_obs: f.obs.value || null,
  });
  if (error) {
    b.disabled = false; b.textContent = 'Confirmar agendamento';
    const m = error.message.includes('CONFLITO') ? 'Esse horário acabou de ser ocupado. Escolha outro, por favor.' : error.message.replace(/^BLOQUEADO:\s*/, '');
    $('#msg').className = 'msg erro'; $('#msg').textContent = m;
    if (error.message.includes('CONFLITO')) mostrarHoras();
    return;
  }
  const pNome = N.profissionais.find((p) => p.id === est.profEscolhido)?.nome || '';
  const txt = `Olá! Acabei de agendar pelo link: ${est.servico.nome} em ${dataBR(est.dia)} às ${est.hora}${pNome ? ' com ' + pNome : ''}. Nome: ${f.nome.value}.`;
  box.innerHTML = `<div class="card sucesso"><div class="ic-grande">✅</div><h2>Horário agendado!</h2>
    <p><b>${esc(est.servico.nome)}</b><br>${dataBR(est.dia)} às ${est.hora}${pNome ? ' · ' + esc(pNome) : ''}</p>
    <p class="suave">${esc(N.nome)}${N.endereco ? ' · ' + esc(N.endereco) : ''}</p>
    ${data?.fidelidade ? cartaoPub(data.fidelidade) : ''}
    ${data?.telefone_negocio ? `<a class="btn zap mt" target="_blank" href="${linkWhats(data.telefone_negocio, txt)}">Avisar pelo WhatsApp</a>` : ''}
    <p class="peq suave mt">Se precisar remarcar ou cancelar, fale com o estabelecimento.</p>
    <button class="btn sec mt" onclick="location.reload()">Fazer outro agendamento</button></div>
    <p class="pub-rodape">Agendamento online por <a href="${esc(CFG.SITE_VENDAS || '#')}" target="_blank">Marcaí</a></p>`;
});

function cartaoPub(f) {
  const meta = Number(f.meta) || 10, selos = Math.min(Number(f.selos) || 0, meta);
  const pontos = Array.from({ length: meta }, (_, i) => `<span class="selo ${i < selos ? 'cheio' : ''}">${i < selos ? '✓' : i + 1}</span>`).join('');
  return `<div class="cartao-fid ${selos >= meta ? 'completo' : ''}" style="text-align:left;--cor-negocio:${esc(N.cor || '#0f9d8a')}">
    <div class="cf-topo"><b>🎁 Seu cartão fidelidade</b><span>${selos}/${meta}</span></div><div class="fid-selos">${pontos}</div>
    <small>${selos >= meta ? `Cartão completo! Você ganhou <b>${esc(f.premio)}</b>. Avise no atendimento.` : `Este atendimento vale mais 1 selo quando concluído. Faltam ${meta - selos} para ganhar <b>${esc(f.premio)}</b>.`}</small></div>`;
}
