// Cadastros: clientes (com pets / ficha), serviços e profissionais.
import { sb, $, $$, esc, moeda, toast, modal, confirmar, linkWhats, iniciais, telBR, dataBR, horaTxt, STATUS, CORES, erroAmigavel } from './core.js';
import { S, seg, ehPro, podeEditar, carregarApoio, preencher, msgs, tela, profPorId, fidelidadeDe, cartaoHTML, resgatarPremio, fidCfg } from './estado.js';
import { abrirAgendamento } from './agenda.js';

// ================================================================== CLIENTES
export async function telaClientes() {
  const cl = seg().cliente;
  tela().innerHTML = `
    <div class="topo"><h1>${esc(cl)}s</h1><div class="acoes">
      <button class="btn contorno" id="exportar">Exportar planilha</button><button class="btn" id="novo">+ Novo ${esc(cl.toLowerCase())}</button></div></div>
    <div class="card"><div class="linha"><input type="search" id="busca" placeholder="Buscar por nome ou telefone…">
      <select id="filtro" style="max-width:200px"><option value="">Todos</option><option value="bloq">Só bloqueados</option>${fidCfg().ativo ? '<option value="premio">🎁 Prêmio liberado</option>' : ''}</select></div>
      <div class="lista mt" id="lista"><p class="vazio">Carregando…</p></div></div>`;
  const { data, error } = await sb.from('clientes').select('*').order('nome').limit(5000);
  if (error) throw error;
  const todos = data || [];
  // quem já completou o cartão fidelidade
  const premiados = new Set();
  if (fidCfg().ativo) {
    const { data: conc } = await sb.from('agendamentos').select('cliente_id').eq('status', 'concluido').limit(20000);
    const cont = {}; (conc || []).forEach((a) => { cont[a.cliente_id] = (cont[a.cliente_id] || 0) + 1; });
    const meta = Number(fidCfg().meta) || 10;
    todos.forEach((c) => { if ((cont[c.id] || 0) - (c.fidel_usados || 0) >= meta) premiados.add(c.id); });
  }
  const desenhar = (txt = '') => {
    const t = txt.toLowerCase().trim(), n = t.replace(/\D/g, '');
    const fl = $('#filtro')?.value;
    const f = todos.filter((c) => (!t || c.nome.toLowerCase().includes(t) || (n && (c.telefone || '').replace(/\D/g, '').includes(n)))
      && (fl !== 'bloq' || c.bloqueado) && (fl !== 'premio' || premiados.has(c.id)));
    $('#lista').innerHTML = f.length ? f.slice(0, 300).map((c) => `
      <div class="item clicavel" data-id="${c.id}"><span class="bolinha" style="background:${CORES[c.nome.length % CORES.length]}">${esc(iniciais(c.nome))}</span>
        <div class="principal"><b>${esc(c.nome)}</b><small>${esc(telBR(c.telefone) || 'sem telefone')}</small></div>
        ${c.bloqueado ? '<span class="tag bloq">🚫 Bloqueado</span>' : ''}
        ${c.telefone ? `<a class="btn zap peq" target="_blank" href="${linkWhats(c.telefone)}" onclick="event.stopPropagation()">WhatsApp</a>` : ''}</div>`).join('')
      : `<p class="vazio">${todos.length ? 'Ninguém encontrado.' : `Nenhum ${cl.toLowerCase()} ainda. Eles aparecem aqui quando você agenda ou quando marcam pelo link.`}</p>`;
    $$('#lista .item').forEach((el) => (el.onclick = () => fichaCliente(el.dataset.id)));
  };
  desenhar();
  $('#busca').oninput = (e) => desenhar(e.target.value);
  $('#filtro').onchange = () => desenhar($('#busca').value);
  $('#novo').onclick = async () => { if (await editarCliente()) telaClientes(); };
  $('#exportar').onclick = () => {
    const linhas = [['Nome', 'Telefone', 'E-mail', 'Nascimento', 'Observações', 'Bloqueado', 'Motivo do bloqueio'], ...todos.map((c) => [c.nome, c.telefone, c.email, c.nascimento, c.obs, c.bloqueado ? 'Sim' : '', c.bloqueio_motivo])];
    baixarCSV(`clientes-${S.neg.slug}.csv`, linhas);
  };
}

export function baixarCSV(nome, linhas) {
  const csv = '﻿' + linhas.map((l) => l.map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function editarCliente(c = {}) {
  if (!podeEditar()) return false;
  const r = await modal(c.id ? `Editar ${seg().cliente.toLowerCase()}` : `Novo ${seg().cliente.toLowerCase()}`, `
    <label>Nome completo</label><input name="nome" required value="${esc(c.nome || '')}">
    <div class="linha"><div><label>WhatsApp</label><input name="telefone" inputmode="tel" value="${esc(c.telefone || '')}" placeholder="(00) 00000-0000"></div>
      <div><label>Data de nascimento</label><input name="nascimento" type="date" value="${esc(c.nascimento || '')}"></div></div>
    <label>E-mail</label><input name="email" type="email" value="${esc(c.email || '')}">
    <label>${esc(seg().ficha)}</label><textarea name="ficha" rows="3" placeholder="${S.neg.segmento === 'clinica' || S.neg.segmento === 'estetica' ? 'Alergias, medicamentos, histórico, queixa principal…' : 'Preferências, cuidados, detalhes importantes…'}">${esc(c.ficha || '')}</textarea>
    <label>Observações</label><textarea name="obs" rows="2">${esc(c.obs || '')}</textarea>`);
  if (!r) return false;
  const linha = { nome: r.nome.trim(), telefone: r.telefone || null, nascimento: r.nascimento || null, email: r.email || null, ficha: r.ficha || null, obs: r.obs || null };
  const q = c.id ? sb.from('clientes').update(linha).eq('id', c.id) : sb.from('clientes').insert({ ...linha, negocio_id: S.neg.id });
  const { error } = await q;
  if (error) { toast(erroAmigavel(error), 'erro'); return false; }
  toast('Cadastro salvo.');
  return true;
}

async function fichaCliente(id) {
  const [{ data: c }, { data: ags }, { data: pets }] = await Promise.all([
    sb.from('clientes').select('*').eq('id', id).single(),
    sb.from('agendamentos').select('*, servicos(nome)').eq('cliente_id', id).order('inicio', { ascending: false }).limit(100),
    sb.from('pets').select('*').eq('cliente_id', id).order('nome'),
  ]);
  if (!c) return;
  const lista = ags || [];
  const gasto = lista.filter((a) => a.pago).reduce((s, a) => s + Number(a.preco), 0);
  const faltas = lista.filter((a) => a.status === 'faltou').length;
  const ultima = lista.find((a) => a.status === 'concluido');
  const ehPet = S.neg.segmento === 'petshop';
  const fid = await fidelidadeDe(c);
  const vars = { cliente: c.nome.split(' ')[0], ...(fid || {}) };
  const M = msgs();

  const r = await modal(c.nome, `
    ${c.bloqueado ? `<div class="aviso-bloq">🚫 <b>Cliente bloqueado</b>: não consegue agendar pelo link.${c.bloqueio_motivo ? ' Motivo: ' + esc(c.bloqueio_motivo) : ''}</div>` : ''}
    <p class="suave" style="margin-top:10px">${esc(telBR(c.telefone) || 'Sem telefone')}${c.email ? ' · ' + esc(c.email) : ''}${c.nascimento ? ' · 🎂 ' + dataBR(c.nascimento) : ''}</p>
    <div class="grade" style="grid-template-columns:repeat(3,1fr);gap:8px">
      <div class="card kpi" style="padding:12px"><div class="rot">Visitas</div><div class="val" style="font-size:20px">${lista.filter((a) => a.status === 'concluido').length}</div></div>
      <div class="card kpi" style="padding:12px"><div class="rot">Total pago</div><div class="val" style="font-size:20px">${moeda(gasto)}</div></div>
      <div class="card kpi" style="padding:12px"><div class="rot">Faltas</div><div class="val" style="font-size:20px">${faltas}</div></div>
    </div>
    ${ultima ? `<p class="peq suave mt">Última visita: ${dataBR(ultima.inicio)}</p>` : ''}
    ${cartaoHTML(fid)}
    ${fid ? `<div class="acoes mt">${fid.completo ? '<button type="button" class="btn acento peq" id="resgatar">🎁 Entregar prêmio</button>' : ''}
      ${c.telefone ? `<a class="btn zap peq" target="_blank" href="${linkWhats(c.telefone, preencher(fid.completo ? M.premio : M.fidelidade, vars))}">Enviar cartão no WhatsApp</a>` : ''}</div>` : ''}
    ${c.telefone ? `<div class="acoes mt"><a class="btn zap peq" target="_blank" href="${linkWhats(c.telefone, preencher(M.saudade, vars))}">Convidar para voltar</a>
      <a class="btn zap peq" target="_blank" href="${linkWhats(c.telefone)}">Abrir conversa</a></div>` : ''}
    ${c.ficha ? `<label>${esc(seg().ficha)}</label><p style="white-space:pre-wrap;margin:0">${esc(c.ficha)}</p>` : ''}
    ${c.obs ? `<label>Observações</label><p style="white-space:pre-wrap;margin:0">${esc(c.obs)}</p>` : ''}
    ${ehPet ? `<label>Pets</label><div class="lista" id="pets">${(pets || []).map((p) => `
      <div class="item"><span style="font-size:22px">${p.especie === 'Gato' ? '🐱' : '🐶'}</span><div class="principal"><b>${esc(p.nome)}</b>
        <small>${esc([p.especie, p.raca, p.porte].filter(Boolean).join(' · '))}${p.obs ? ' — ' + esc(p.obs) : ''}</small></div>
        <button type="button" class="btn sec peq" data-pet="${p.id}">Editar</button></div>`).join('') || '<p class="suave peq">Nenhum pet cadastrado.</p>'}</div>
      <button type="button" class="btn sec peq mt" id="add-pet">+ Adicionar pet</button>` : ''}
    <label>Histórico</label>
    <div class="lista">${lista.slice(0, 30).map((a) => `<div class="item"><div class="principal"><b>${dataBR(a.inicio)} · ${horaTxt(a.inicio)}</b>
      <small>${esc(a.servicos?.nome || '')} · ${esc(profPorId(a.profissional_id)?.nome || '')}</small></div>
      <span class="tag ${a.status}">${STATUS[a.status]}</span><b>${moeda(a.preco)}</b></div>`).join('') || '<p class="suave peq">Ainda sem atendimentos.</p>'}</div>`, {
    botao: null, largo: true,
    extras: `<button type="button" class="btn perigo" id="apagar">Excluir</button><button type="button" class="btn sec" id="bloquear">${c.bloqueado ? 'Desbloquear' : '🚫 Bloquear'}</button><button type="button" class="btn contorno" id="editar">Editar</button><button type="button" class="btn" id="agendar">Agendar</button>`,
    onOpen: (form, fechar) => {
      $('#editar', form).onclick = () => fechar('editar');
      $('#agendar', form).onclick = () => fechar('agendar');
      $('#apagar', form).onclick = () => fechar('apagar');
      $('#bloquear', form).onclick = () => fechar('bloquear');
      $('#resgatar', form)?.addEventListener('click', () => fechar('resgatar'));
      $('#add-pet', form)?.addEventListener('click', () => fechar('pet'));
      $$('[data-pet]', form).forEach((b) => (b.onclick = () => fechar('pet:' + b.dataset.pet)));
    },
  });
  if (r === 'editar') { if (await editarCliente(c)) return telaClientes(); return fichaCliente(id); }
  if (r === 'agendar') { await abrirAgendamento(null, { cliente_id: id }); return; }
  if (r === 'bloquear') { await alternarBloqueio(c); return fichaCliente(id); }
  if (r === 'resgatar') {
    if (!podeEditar()) return;
    if (!(await confirmar(`Entregar "${fid.premio}" para ${c.nome}? O cartão recomeça do zero (selos extras continuam).`, 'Entregar prêmio'))) return fichaCliente(id);
    try { await resgatarPremio(c, fid); toast('Prêmio entregue! Cartão novo começando. 🎉'); } catch (e) { toast(erroAmigavel(e), 'erro'); }
    return fichaCliente(id);
  }
  if (r === 'apagar') {
    if (!podeEditar()) return;
    if (!(await confirmar(`Excluir ${c.nome}? O histórico de agendamentos continua no caixa, mas sem o nome.`, 'Excluir'))) return;
    const { error } = await sb.from('clientes').delete().eq('id', id);
    if (error) return toast(erroAmigavel(error), 'erro');
    toast('Cadastro excluído.'); return telaClientes();
  }
  if (r && r.startsWith('pet')) {
    const pet = (pets || []).find((p) => p.id === r.split(':')[1]) || {};
    await editarPet(c.id, pet);
    return fichaCliente(id);
  }
}

export async function alternarBloqueio(c) {
  if (!podeEditar()) return false;
  if (c.bloqueado) {
    const { error } = await sb.from('clientes').update({ bloqueado: false, bloqueio_motivo: null }).eq('id', c.id);
    if (error) { toast(erroAmigavel(error), 'erro'); return false; }
    toast('Cliente desbloqueado.'); return true;
  }
  const r = await modal(`Bloquear ${c.nome}`, `
    <p class="suave">Clientes bloqueados <b>não conseguem marcar pelo link</b> de agendamento online (a pessoa vê um aviso para falar com você). Você ainda pode agendar para ela manualmente, se quiser.</p>
    <label>Motivo (só você vê)</label><input name="motivo" placeholder="Ex.: faltou 3 vezes sem avisar">`, { botao: 'Bloquear' });
  if (!r) return false;
  const { error } = await sb.from('clientes').update({ bloqueado: true, bloqueio_motivo: r.motivo || null }).eq('id', c.id);
  if (error) { toast(erroAmigavel(error), 'erro'); return false; }
  toast('Cliente bloqueado.'); return true;
}

async function editarPet(clienteId, p) {
  if (!podeEditar()) return;
  const r = await modal(p.id ? 'Editar pet' : 'Novo pet', `
    <label>Nome do pet</label><input name="nome" required value="${esc(p.nome || '')}">
    <div class="linha3"><div><label>Espécie</label><select name="especie">${['Cachorro', 'Gato', 'Outro'].map((e) => `<option ${p.especie === e ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
      <div><label>Raça</label><input name="raca" value="${esc(p.raca || '')}"></div>
      <div><label>Porte</label><select name="porte">${['', 'Pequeno', 'Médio', 'Grande'].map((e) => `<option ${p.porte === e ? 'selected' : ''}>${e}</option>`).join('')}</select></div></div>
    <label>Observações (temperamento, alergias, cuidados)</label><textarea name="obs" rows="2">${esc(p.obs || '')}</textarea>`,
  { extras: p.id ? '<button type="button" class="btn perigo" id="del-pet">Excluir</button>' : '',
    onOpen: (form, fechar) => $('#del-pet', form)?.addEventListener('click', () => fechar({ apagar: true })) });
  if (!r) return;
  if (r.apagar) { await sb.from('pets').delete().eq('id', p.id); toast('Pet removido.'); return; }
  const linha = { nome: r.nome, especie: r.especie, raca: r.raca || null, porte: r.porte || null, obs: r.obs || null };
  const { error } = p.id ? await sb.from('pets').update(linha).eq('id', p.id)
    : await sb.from('pets').insert({ ...linha, negocio_id: S.neg.id, cliente_id: clienteId });
  toast(error ? erroAmigavel(error) : 'Pet salvo.', error ? 'erro' : 'ok');
}

// ================================================================== SERVIÇOS
export async function telaServicos() {
  await carregarApoio();
  tela().innerHTML = `
    <div class="topo"><h1>Serviços</h1><button class="btn" id="novo">+ Novo serviço</button></div>
    <div class="card"><div class="lista">${S.servs.map((s) => `
      <div class="item clicavel" data-id="${s.id}"><div class="principal"><b>${esc(s.nome)} ${s.ativo ? '' : '<span class="tag">inativo</span>'}</b>
        <small>${s.duracao_min} min${s.online ? ' · aparece no link de agendamento' : ' · só agendamento interno'}</small></div><b>${moeda(s.preco)}</b></div>`).join('')
      || '<p class="vazio">Nenhum serviço cadastrado.</p>'}</div></div>`;
  $('#novo').onclick = () => editarServico();
  $$('#tela .item').forEach((el) => (el.onclick = () => editarServico(S.servs.find((s) => s.id === el.dataset.id))));
}

async function editarServico(s = { ativo: true, online: true, duracao_min: 30 }) {
  if (!podeEditar()) return;
  const r = await modal(s.id ? 'Editar serviço' : 'Novo serviço', `
    <label>Nome do serviço</label><input name="nome" required value="${esc(s.nome || '')}" placeholder="Ex.: Corte + escova">
    <div class="linha"><div><label>Duração (minutos)</label><input name="duracao_min" type="number" min="5" step="5" required value="${s.duracao_min}"></div>
      <div><label>Preço (R$)</label><input name="preco" type="number" min="0" step="0.01" required value="${s.preco ?? ''}"></div></div>
    <label class="check"><input type="checkbox" name="online" ${s.online ? 'checked' : ''}> Mostrar no link de agendamento online</label>
    <label class="check"><input type="checkbox" name="ativo" ${s.ativo ? 'checked' : ''}> Serviço ativo</label>`,
  { extras: s.id ? '<button type="button" class="btn perigo" id="del">Excluir</button>' : '',
    onOpen: (form, fechar) => $('#del', form)?.addEventListener('click', () => fechar({ apagar: true })) });
  if (!r) return;
  if (r.apagar) {
    if (!(await confirmar('Excluir este serviço? Os agendamentos antigos continuam salvos.', 'Excluir'))) return;
    const { error } = await sb.from('servicos').delete().eq('id', s.id);
    if (error) return toast(erroAmigavel(error), 'erro');
  } else {
    const linha = { nome: r.nome.trim(), duracao_min: Number(r.duracao_min), preco: Number(r.preco), online: !!r.online, ativo: !!r.ativo };
    const { error } = s.id ? await sb.from('servicos').update(linha).eq('id', s.id) : await sb.from('servicos').insert({ ...linha, negocio_id: S.neg.id });
    if (error) return toast(erroAmigavel(error), 'erro');
    localStorage.setItem('marcai_srv_' + S.neg.id, '1');
  }
  toast('Serviços atualizados.');
  telaServicos();
}

// ================================================================== PROFISSIONAIS
export async function telaProfissionais() {
  await carregarApoio();
  const ativos = S.profs.filter((p) => p.ativo).length;
  tela().innerHTML = `
    <div class="topo"><h1>Profissionais</h1><button class="btn" id="novo">+ Novo profissional</button></div>
    ${ehPro() ? '' : `<div class="faixa info"><span>Plano Essencial: até 3 profissionais ativos (${ativos}/3).</span><a class="btn peq" href="#assinatura">Ilimitados no Profissional</a></div>`}
    <div class="card"><div class="lista">${S.profs.map((p) => `
      <div class="item clicavel" data-id="${p.id}"><span class="bolinha" style="background:${esc(p.cor)}">${esc(iniciais(p.nome))}</span>
        <div class="principal"><b>${esc(p.nome)} ${p.ativo ? '' : '<span class="tag">inativo</span>'}</b>
        <small>${esc(telBR(p.telefone) || '')}${Number(p.comissao_pct) ? ` · comissão ${Number(p.comissao_pct)}%` : ''}</small></div></div>`).join('')
      || '<p class="vazio">Nenhum profissional ainda.</p>'}</div></div>`;
  $('#novo').onclick = () => editarProf();
  $$('#tela .item').forEach((el) => (el.onclick = () => editarProf(S.profs.find((p) => p.id === el.dataset.id))));
}

async function editarProf(p = { ativo: true, cor: CORES[S.profs.length % CORES.length], comissao_pct: 0 }) {
  if (!podeEditar()) return;
  const r = await modal(p.id ? 'Editar profissional' : 'Novo profissional', `
    <label>Nome</label><input name="nome" required value="${esc(p.nome || '')}">
    <div class="linha"><div><label>WhatsApp</label><input name="telefone" inputmode="tel" value="${esc(p.telefone || '')}"></div>
      <div><label>Comissão (%)</label><input name="comissao_pct" type="number" min="0" max="100" step="0.5" value="${Number(p.comissao_pct) || 0}"></div></div>
    <label>Cor na agenda</label><div class="dias-semana">${CORES.map((c) => `<label><input type="radio" name="cor" value="${c}" ${p.cor === c ? 'checked' : ''}><span class="cor-amostra" style="background:${c}"></span></label>`).join('')}</div>
    <label class="check"><input type="checkbox" name="ativo" ${p.ativo ? 'checked' : ''}> Atendendo (aparece na agenda e no link)</label>`,
  { extras: p.id ? '<button type="button" class="btn perigo" id="del">Excluir</button>' : '',
    onOpen: (form, fechar) => $('#del', form)?.addEventListener('click', () => fechar({ apagar: true })) });
  if (!r) return;
  let error;
  if (r.apagar) {
    if (!(await confirmar('Excluir este profissional? Os agendamentos dele ficam sem profissional. Se preferir, apenas desmarque "Atendendo".', 'Excluir'))) return;
    ({ error } = await sb.from('profissionais').delete().eq('id', p.id));
  } else {
    const linha = { nome: r.nome.trim(), telefone: r.telefone || null, comissao_pct: Number(r.comissao_pct || 0), cor: r.cor || p.cor, ativo: !!r.ativo };
    ({ error } = p.id ? await sb.from('profissionais').update(linha).eq('id', p.id)
      : await sb.from('profissionais').insert({ ...linha, negocio_id: S.neg.id, ordem: S.profs.length }));
  }
  if (error) return toast(erroAmigavel(error), 'erro');
  localStorage.setItem('marcai_prof_' + S.neg.id, '1');
  toast('Equipe atualizada.');
  telaProfissionais();
}
