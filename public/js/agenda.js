// Agenda: visão do dia com uma coluna por profissional + janela de agendamento.
import { sb, $, $$, esc, moeda, hojeISO, horaTxt, dataLonga, somaDias, minutos, hhmm, z, toast, modal, confirmar,
  linkWhats, iniciais, STATUS, FORMAS, erroAmigavel, horariosLivres, dataBR, telBR } from './core.js';
import { S, seg, profAtivos, servAtivos, profPorId, servPorId, podeEditar, preencher, msgs, htmlSelect, tela, fidelidadeDe, cartaoHTML } from './estado.js';

let dia = hojeISO();
const ALT = 22; // altura (px) de cada fatia de 15 minutos

export async function telaAgenda() {
  const h = S.neg.horario || {};
  const profs = profAtivos();
  tela().innerHTML = `
    <div class="topo"><h1>Agenda</h1><div class="acoes"><button class="btn" id="novo">+ Novo agendamento</button></div></div>
    <div class="agenda-barra">
      <button class="btn sec peq" id="ant" aria-label="Dia anterior">‹</button>
      <button class="btn sec peq" id="hoje">Hoje</button>
      <button class="btn sec peq" id="prox" aria-label="Próximo dia">›</button>
      <span class="data-tit" id="titulo-dia"></span>
      <input type="date" id="escolher-dia" value="${dia}">
    </div>
    <div class="agenda" id="agenda"><p class="vazio">Carregando…</p></div>
    ${profs.length ? '' : '<p class="vazio">Cadastre pelo menos um profissional para usar a agenda. <a href="#profissionais">Cadastrar</a></p>'}`;

  $('#ant').onclick = () => { dia = somaDias(dia, -1); desenhar(); };
  $('#prox').onclick = () => { dia = somaDias(dia, 1); desenhar(); };
  $('#hoje').onclick = () => { dia = hojeISO(); desenhar(); };
  $('#escolher-dia').onchange = (e) => { if (e.target.value) { dia = e.target.value; desenhar(); } };
  $('#novo').onclick = async () => { if (await abrirAgendamento(null, { data: dia })) desenhar(); };
  await desenhar();

  async function desenhar() {
    $('#titulo-dia').textContent = dataLonga(dia);
    $('#escolher-dia').value = dia;
    const ini = new Date(dia + 'T00:00:00'), fim = new Date(dia + 'T23:59:59');
    const { data, error } = await sb.from('agendamentos')
      .select('*, clientes(nome,telefone,bloqueado), servicos(nome), pets(nome)')
      .gte('inicio', ini.toISOString()).lte('inicio', fim.toISOString()).neq('status', 'cancelado').order('inicio');
    if (error) { $('#agenda').innerHTML = `<p class="vazio">${esc(erroAmigavel(error))}</p>`; return; }
    const ags = data || [];

    // faixa de horas mostrada: funcionamento, ampliada se houver horários fora dele
    let mIni = minutos(h.abre || '08:00'), mFim = minutos(h.fecha || '19:00');
    ags.forEach((a) => {
      const i = new Date(a.inicio), f = new Date(a.fim);
      mIni = Math.min(mIni, i.getHours() * 60 + i.getMinutes());
      mFim = Math.max(mFim, f.getHours() * 60 + f.getMinutes());
    });
    mIni = Math.floor(mIni / 60) * 60; mFim = Math.ceil(mFim / 60) * 60;
    const fatias = (mFim - mIni) / 15;
    const aberto = (h.dias || []).includes(new Date(dia + 'T12:00:00').getDay());
    const colunas = profs.length ? profs : [{ id: null, nome: 'Agenda', cor: '#0f9d8a' }];

    let html = `<div class="agenda-grade" style="grid-template-columns: 58px repeat(${colunas.length}, minmax(170px, 1fr))">
      <div class="ag-cab ag-horas" style="z-index:4"></div>
      ${colunas.map((p) => `<div class="ag-cab"><span class="bolinha" style="background:${esc(p.cor)}">${esc(iniciais(p.nome))}</span>${esc(p.nome)}</div>`).join('')}
      <div class="ag-horas" style="height:${fatias * ALT}px">${Array.from({ length: fatias / 4 }, (_, i) =>
        `<div class="ag-hora" style="height:${ALT * 4}px">${i ? hhmm(mIni + i * 60) : ''}</div>`).join('')}</div>`;
    colunas.forEach((p) => {
      html += `<div class="ag-col" data-prof="${p.id || ''}" style="height:${fatias * ALT}px">`;
      for (let i = 0; i < fatias; i++) {
        const m = mIni + i * 15;
        const fora = !aberto || m < minutos(h.abre) || m >= minutos(h.fecha) ||
          (h.pausa_ini && h.pausa_fim && m >= minutos(h.pausa_ini) && m < minutos(h.pausa_fim));
        html += `<div class="ag-slot ${fora ? 'fechado' : ''}" data-h="${hhmm(m)}" style="height:${ALT}px"></div>`;
      }
      ags.filter((a) => (a.profissional_id || null) === (p.id || null) || (!p.id)).forEach((a) => {
        const i = new Date(a.inicio), f = new Date(a.fim);
        const top = ((i.getHours() * 60 + i.getMinutes()) - mIni) / 15 * ALT;
        const alt = Math.max(ALT, (f - i) / 60e3 / 15 * ALT - 2);
        const quem = a.clientes?.nome || 'Sem nome';
        const pet = a.pets?.nome ? ` 🐾 ${a.pets.nome}` : '';
        html += `<div class="ag-ev ${a.status}" data-id="${a.id}" style="top:${top}px;height:${alt}px;border-left-color:${esc(p.cor || '#0f9d8a')}">
          <span class="selos">${a.pago ? '💲' : ''}${a.origem === 'online' ? '🌐' : ''}${a.status === 'confirmado' ? '✅' : ''}</span>
          <b>${horaTxt(a.inicio)} ${a.clientes?.bloqueado ? '🚫 ' : ''}${esc(quem)}</b><small>${esc((a.servicos?.nome || '') + pet)}</small></div>`;
      });
      html += `</div>`;
    });
    html += `</div>`;
    $('#agenda').innerHTML = html;

    // linha do "agora"
    if (dia === hojeISO()) {
      const agora = new Date(); const m = agora.getHours() * 60 + agora.getMinutes();
      if (m >= mIni && m <= mFim) $$('.ag-col').forEach((c) => c.insertAdjacentHTML('beforeend', `<div class="ag-agora" style="top:${(m - mIni) / 15 * ALT}px"></div>`));
      const alvo = Math.max(0, (m - mIni) / 15 * ALT - 120);
      $('#agenda').scrollTop = alvo;
    }

    $$('.ag-slot:not(.fechado)').forEach((s) => (s.onclick = async () => {
      const prof = s.closest('.ag-col').dataset.prof || null;
      if (await abrirAgendamento(null, { data: dia, hora: s.dataset.h, profissional_id: prof })) desenhar();
    }));
    $$('.ag-ev').forEach((ev) => (ev.onclick = async (e) => { e.stopPropagation(); if (await abrirAgendamento(ev.dataset.id)) desenhar(); }));
  }
}

// ------------------------------------------------------------------ janela de agendamento
export async function abrirAgendamento(id, preset = {}) {
  let ag = null;
  if (id) {
    const { data, error } = await sb.from('agendamentos').select('*, clientes(*), servicos(nome), pets(nome)').eq('id', id).single();
    if (error) { toast(erroAmigavel(error), 'erro'); return false; }
    ag = data;
    return detalhes(ag);
  }
  return formulario(null, preset);
}

async function formulario(ag, preset) {
  if (!podeEditar()) return false;
  if (!profAtivos().length) { toast('Cadastre um profissional primeiro.', 'erro'); location.hash = '#profissionais'; return false; }
  const { data: clientes } = await sb.from('clientes').select('id,nome,telefone,bloqueado,bloqueio_motivo').order('nome').limit(5000);
  const lista = clientes || [];
  const ehPet = S.neg.segmento === 'petshop';
  const ini = ag ? new Date(ag.inicio) : null;
  const v = {
    cliente_id: ag?.cliente_id || preset.cliente_id || '',
    servico_id: ag?.servico_id || preset.servico_id || servAtivos()[0]?.id || '',
    profissional_id: ag?.profissional_id || preset.profissional_id || profAtivos()[0]?.id || '',
    data: ag ? hojeISO(ini) : preset.data || hojeISO(),
    hora: ag ? `${z(ini.getHours())}:${z(ini.getMinutes())}` : preset.hora || '',
    preco: ag?.preco ?? '',
    obs: ag?.obs || '',
  };
  const cli = lista.find((c) => c.id === v.cliente_id);

  const corpo = `
    <label for="f-cliente">${esc(seg().cliente)}</label>
    <input id="f-cliente" list="dl-clientes" placeholder="Digite o nome ou o telefone" autocomplete="off" value="${esc(cli ? `${cli.nome}${cli.telefone ? ' · ' + telBR(cli.telefone) : ''}` : '')}" required>
    <datalist id="dl-clientes">${lista.map((c) => `<option value="${esc(c.nome + (c.telefone ? ' · ' + telBR(c.telefone) : ''))}">`).join('')}</datalist>
    <input type="hidden" name="cliente_id" value="${esc(v.cliente_id)}">
    <div id="aviso-bloq" class="aviso-bloq oculto"></div>
    <div id="novo-cli" class="linha oculto"><div><label>WhatsApp do novo ${esc(seg().cliente.toLowerCase())}</label><input name="novo_tel" inputmode="tel" placeholder="(00) 00000-0000"></div>
      <div><p class="ajuda" style="margin-top:34px">Novo cadastro será criado ao salvar.</p></div></div>
    ${ehPet ? `<label for="f-pet">Pet</label><input id="f-pet" name="pet" list="dl-pets" placeholder="Nome do pet" value="${esc(ag?.pets?.nome || '')}"><datalist id="dl-pets"></datalist>` : ''}
    <div class="linha">
      <div><label>Serviço</label>${htmlSelect('servico_id', servAtivos().map((s) => [s.id, `${s.nome} (${s.duracao_min} min)`]), v.servico_id)}</div>
      <div><label>Profissional</label>${htmlSelect('profissional_id', profAtivos().map((p) => [p.id, p.nome]), v.profissional_id)}</div>
    </div>
    <div class="linha3">
      <div><label>Data</label><input type="date" name="data" value="${v.data}" required></div>
      <div><label>Horário</label><select name="hora" id="f-hora" required></select></div>
      <div><label>Valor (R$)</label><input name="preco" type="number" step="0.01" min="0" value="${esc(v.preco)}" id="f-preco"></div>
    </div>
    <label class="check peq"><input type="checkbox" id="f-livre"> Escolher outro horário (encaixe / fora da grade)</label>
    <input type="time" name="hora_livre" id="f-hora-livre" class="oculto" step="300">
    <label>Observações</label><textarea name="obs" rows="2">${esc(v.obs)}</textarea>`;

  const r = await modal(ag ? 'Editar agendamento' : 'Novo agendamento', corpo, {
    botao: ag ? 'Salvar alterações' : 'Agendar',
    onOpen: (form) => {
      const inCli = $('#f-cliente', form), hid = form.cliente_id;
      const casar = () => {
        const txt = inCli.value.trim();
        const c = lista.find((c) => `${c.nome}${c.telefone ? ' · ' + telBR(c.telefone) : ''}` === txt);
        hid.value = c?.id || '';
        const av = $('#aviso-bloq', form);
        av.classList.toggle('oculto', !c?.bloqueado);
        if (c?.bloqueado) av.innerHTML = `🚫 <b>Cliente bloqueado.</b>${c.bloqueio_motivo ? ' Motivo: ' + esc(c.bloqueio_motivo) + '.' : ''} Você ainda pode agendar, se quiser.`;
        $('#novo-cli', form).classList.toggle('oculto', !!c || !txt);
        if (ehPet) carregarPets(c?.id);
      };
      const carregarPets = async (cid) => {
        const dl = $('#dl-pets', form); dl.innerHTML = '';
        if (!cid) return;
        const { data } = await sb.from('pets').select('nome').eq('cliente_id', cid);
        dl.innerHTML = (data || []).map((p) => `<option value="${esc(p.nome)}">`).join('');
        if (data?.length === 1 && !$('#f-pet', form).value) $('#f-pet', form).value = data[0].nome;
      };
      inCli.addEventListener('input', casar); inCli.addEventListener('change', casar);
      if (ehPet && v.cliente_id) carregarPets(v.cliente_id);

      const atualizarPreco = () => {
        const s = servPorId(form.servico_id.value);
        if (s && (!ag || form.servico_id.value !== ag.servico_id)) $('#f-preco', form).value = s.preco;
      };
      if (!ag) atualizarPreco();
      const atualizarHoras = async () => {
        const s = servPorId(form.servico_id.value);
        const dur = s?.duracao_min || 30;
        const d = form.data.value;
        const ini = new Date(d + 'T00:00:00'), fim = new Date(d + 'T23:59:59');
        const { data } = await sb.from('agendamentos').select('id,profissional_id,inicio,fim')
          .gte('inicio', ini.toISOString()).lte('inicio', fim.toISOString()).in('status', ['agendado', 'confirmado', 'concluido']);
        const ocup = (data || []).filter((o) => o.id !== ag?.id);
        const livres = horariosLivres({ horario: { ...S.neg.horario, antecedencia_horas: 0 }, dataISO: d, duracao: dur, ocupados: ocup,
          profissionalId: form.profissional_id.value, agora: new Date(Date.now() - 864e5 * 400) });
        if (v.hora && !livres.includes(v.hora) && d === v.data) livres.unshift(v.hora);
        const sel = $('#f-hora', form);
        sel.innerHTML = livres.length ? livres.map((x) => `<option ${x === (sel.dataset.v || v.hora) ? 'selected' : ''}>${x}</option>`).join('')
          : '<option value="">Sem horários livres</option>';
      };
      $('#f-hora', form).addEventListener('change', (e) => (e.target.dataset.v = e.target.value));
      form.servico_id.addEventListener('change', () => { atualizarPreco(); atualizarHoras(); });
      form.profissional_id.addEventListener('change', atualizarHoras);
      form.data.addEventListener('change', atualizarHoras);
      $('#f-livre', form).addEventListener('change', (e) => {
        $('#f-hora-livre', form).classList.toggle('oculto', !e.target.checked);
        $('#f-hora', form).required = !e.target.checked;
        $('#f-hora-livre', form).required = e.target.checked;
      });
      atualizarHoras();
      casar();
    },
  });
  if (!r) return false;

  try {
    let clienteId = r.cliente_id;
    const nomeDigitado = ($('#f-cliente')?.value || '').split(' · ')[0].trim();
    if (!clienteId) {
      const nome = r.cliente_txt || nomeDigitado;
      const { data, error } = await sb.from('clientes').insert({ negocio_id: S.neg.id, nome: nome || 'Cliente', telefone: r.novo_tel || null }).select('id').single();
      if (error) throw error;
      clienteId = data.id;
    }
    let petId = null;
    if (S.neg.segmento === 'petshop' && r.pet?.trim()) {
      const { data: pets } = await sb.from('pets').select('id,nome').eq('cliente_id', clienteId);
      const achou = (pets || []).find((p) => p.nome.toLowerCase() === r.pet.trim().toLowerCase());
      if (achou) petId = achou.id;
      else {
        const { data, error } = await sb.from('pets').insert({ negocio_id: S.neg.id, cliente_id: clienteId, nome: r.pet.trim() }).select('id').single();
        if (error) throw error;
        petId = data.id;
      }
    }
    const hora = r.hora_livre || r.hora;
    if (!hora) throw new Error('Escolha um horário.');
    const s = servPorId(r.servico_id);
    const inicio = new Date(`${r.data}T${hora}:00`);
    const fim = new Date(inicio.getTime() + (s?.duracao_min || 30) * 60e3);
    const linha = {
      negocio_id: S.neg.id, cliente_id: clienteId, pet_id: petId, servico_id: r.servico_id || null, profissional_id: r.profissional_id || null,
      inicio: inicio.toISOString(), fim: fim.toISOString(), preco: Number(r.preco || 0), obs: r.obs || null,
    };
    const q = ag ? sb.from('agendamentos').update(linha).eq('id', ag.id) : sb.from('agendamentos').insert(linha);
    const { error } = await q;
    if (error) throw error;
    toast(ag ? 'Agendamento atualizado.' : 'Horário agendado! ✅');
    return true;
  } catch (e) {
    toast(erroAmigavel(e), 'erro');
    return false;
  }
}

async function detalhes(ag) {
  const c = ag.clientes || {};
  const fid = await fidelidadeDe(c);
  const p = profPorId(ag.profissional_id);
  const ini = new Date(ag.inicio);
  const vars = { cliente: (c.nome || '').split(' ')[0], servico: ag.servicos?.nome || '', data: dataBR(ag.inicio),
    hora: horaTxt(ag.inicio), profissional: p?.nome || '' };
  const M = msgs();
  const zap = (k) => c.telefone ? `<a class="btn zap peq" target="_blank" href="${linkWhats(c.telefone, preencher(M[k], vars))}">${{ confirmacao: 'Pedir confirmação', lembrete: 'Lembrete', pos: 'Pós-atendimento' }[k]}</a>` : '';

  const corpo = `
    <div class="item" style="padding-top:10px"><span class="bolinha" style="background:${esc(p?.cor || '#0f9d8a')}">${esc(iniciais(c.nome))}</span>
      <div class="principal"><b>${esc(c.nome || 'Sem cadastro')}</b><small>${esc(telBR(c.telefone) || 'sem telefone')}${ag.pets?.nome ? ' · 🐾 ' + esc(ag.pets.nome) : ''}</small></div>
      <span class="tag ${ag.status}">${STATUS[ag.status]}</span></div>
    ${c.bloqueado ? `<div class="aviso-bloq">🚫 Cliente bloqueado${c.bloqueio_motivo ? ': ' + esc(c.bloqueio_motivo) : ''}</div>` : ''}
    <div class="linha mt">
      <div><span class="suave peq">Serviço</span><br><b>${esc(ag.servicos?.nome || '—')}</b></div>
      <div><span class="suave peq">Quando</span><br><b>${esc(ini.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }))} · ${horaTxt(ag.inicio)}–${horaTxt(ag.fim)}</b></div>
      <div><span class="suave peq">Profissional</span><br><b>${esc(p?.nome || '—')}</b></div>
      <div><span class="suave peq">Valor</span><br><b>${moeda(ag.preco)}</b> ${ag.pago ? '<span class="tag pago">Pago</span>' : ''}</div>
    </div>
    ${ag.obs ? `<p class="mt"><span class="suave peq">Observações</span><br>${esc(ag.obs)}</p>` : ''}
    ${ag.origem === 'online' ? '<p class="peq suave mt">🌐 Marcado pelo link de agendamento online.</p>' : ''}
    ${cartaoHTML(fid)}
    ${c.telefone ? `<label>Mensagem no WhatsApp</label><div class="acoes">${zap('confirmacao')}${zap('lembrete')}${zap('pos')}</div>` : ''}
    <label>Status</label>
    <div class="acoes">${['confirmado', 'concluido', 'faltou', 'cancelado'].map((s) =>
      `<button type="button" class="btn ${ag.status === s ? '' : 'sec'} peq" data-st="${s}">${STATUS[s]}</button>`).join('')}</div>
    <label>Pagamento</label>
    <div class="acoes"><select id="forma" style="width:auto">${Object.entries(FORMAS).map(([k, t]) =>
      `<option value="${k}" ${ag.forma_pagamento === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <button type="button" class="btn ${ag.pago ? 'sec' : 'ok'} peq" id="pagar">${ag.pago ? 'Desmarcar pagamento' : '💲 Recebi o pagamento'}</button></div>`;

  let mudou = false;
  const r = await modal('Agendamento', corpo, {
    botao: null,
    extras: `<button type="button" class="btn perigo" id="excluir">Excluir</button><button type="button" class="btn contorno" id="editar">Editar</button>`,
    onOpen: (form, fechar) => {
      const atualizar = async (dados, msg) => {
        if (!podeEditar()) return;
        const { error } = await sb.from('agendamentos').update(dados).eq('id', ag.id);
        if (error) return toast(erroAmigavel(error), 'erro');
        toast(msg); mudou = true; fechar('ok');
      };
      $$('[data-st]', form).forEach((b) => (b.onclick = () => {
        const st = b.dataset.st;
        const extra = st === 'concluido' && !ag.pago ? { pago: true, forma_pagamento: $('#forma', form).value } : {};
        let msg = st === 'concluido' ? 'Atendimento concluído e lançado no caixa. 💚' : `Status: ${STATUS[st]}`;
        if (fid && st === 'concluido' && ag.status !== 'concluido') {
          const n = fid.selos + 1;
          msg += n >= fid.meta ? ` 🎁 Cartão fidelidade completo: ${fid.premio}!` : ` Selo ${n}/${fid.meta} no cartão fidelidade.`;
        }
        atualizar({ status: st, ...extra }, msg);
      }));
      $('#pagar', form).onclick = () => atualizar({ pago: !ag.pago, forma_pagamento: $('#forma', form).value },
        ag.pago ? 'Pagamento desmarcado.' : 'Pagamento registrado no caixa.');
      $('#editar', form).onclick = async () => { fechar('editar'); };
      $('#excluir', form).onclick = async () => {
        if (!podeEditar()) return;
        if (!(await confirmar('Excluir este agendamento? Se ele estava pago, o valor sai do caixa.', 'Excluir'))) return;
        const { error } = await sb.from('agendamentos').delete().eq('id', ag.id);
        if (error) return toast(erroAmigavel(error), 'erro');
        toast('Agendamento excluído.'); mudou = true; fechar('ok');
      };
    },
  });
  if (r === 'editar') return formulario(ag, {});
  return mudou;
}
