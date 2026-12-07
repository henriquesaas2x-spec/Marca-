// WhatsApp: lembretes com 1 toque, mensagens prontas, aniversariantes, clientes sumidos e envio automático (API oficial).
import { sb, $, $$, esc, hojeISO, somaDias, horaTxt, dataBR, toast, linkWhats, telBR, erroAmigavel } from './core.js';
import { S, ehPro, podeEditar, preencher, msgs, MENSAGENS_PADRAO, travaPro, profPorId, carregarNegocio, tela } from './estado.js';

let aba = 'lembretes';
const NOMES = { confirmacao: 'Confirmação do horário', lembrete: 'Lembrete (véspera)', pos: 'Pós-atendimento', aniversario: 'Aniversário', saudade: 'Cliente sumido', fidelidade: 'Cartão fidelidade (andamento)', premio: 'Cartão fidelidade (prêmio liberado)' };

export async function telaWhatsapp() {
  tela().innerHTML = `
    <div class="topo"><h1>WhatsApp</h1></div>
    <div class="abas-int">${[['lembretes', 'Lembretes de amanhã'], ['relacionamento', 'Aniversários e sumidos'], ['mensagens', 'Mensagens prontas'], ['automatico', 'Envio automático' + (ehPro() ? '' : ' 🔒')]]
      .map(([k, t]) => `<button data-aba="${k}" class="${aba === k ? 'ativa' : ''}">${t}</button>`).join('')}</div>
    <div id="zap"></div>`;
  $$('.abas-int button').forEach((b) => (b.onclick = () => { aba = b.dataset.aba; telaWhatsapp(); }));
  const box = $('#zap');
  if (aba === 'lembretes') return lembretes(box);
  if (aba === 'relacionamento') return relacionamento(box);
  if (aba === 'mensagens') return mensagens(box);
  return automatico(box);
}

async function lembretes(box) {
  const amanha = somaDias(hojeISO(), 1);
  const { data } = await sb.from('agendamentos').select('*, clientes(nome,telefone), servicos(nome)')
    .gte('inicio', new Date(amanha + 'T00:00:00').toISOString()).lte('inicio', new Date(amanha + 'T23:59:59').toISOString())
    .in('status', ['agendado', 'confirmado']).order('inicio');
  const ags = data || [];
  const M = msgs();
  box.innerHTML = `<div class="card"><h2>Lembretes para amanhã (${dataBR(amanha)})</h2>
    <p class="peq suave">Toque em "Enviar" e o WhatsApp abre com a mensagem pronta. Lembrar o cliente na véspera reduz muito as faltas.
    ${ehPro() ? 'Com o envio automático ligado, isso acontece sozinho.' : ''}</p>
    <div class="lista">${ags.map((a) => {
      const vars = { cliente: (a.clientes?.nome || '').split(' ')[0], servico: a.servicos?.nome, data: dataBR(a.inicio), hora: horaTxt(a.inicio), profissional: profPorId(a.profissional_id)?.nome };
      return `<div class="item"><span class="hora-badge">${horaTxt(a.inicio)}</span><div class="principal"><b>${esc(a.clientes?.nome || 'Sem nome')}</b>
        <small>${esc(a.servicos?.nome || '')}${a.lembrete_em ? ' · ✅ lembrete automático enviado' : ''}</small></div>
        ${a.clientes?.telefone ? `<a class="btn zap peq" target="_blank" href="${linkWhats(a.clientes.telefone, preencher(M.lembrete, vars))}">Enviar</a>` : '<span class="suave peq">sem telefone</span>'}</div>`;
    }).join('') || '<p class="vazio">Nenhum horário marcado para amanhã.</p>'}</div></div>`;
}

async function relacionamento(box) {
  const { data: clientes } = await sb.from('clientes').select('id,nome,telefone,nascimento').limit(5000);
  const { data: ult } = await sb.from('agendamentos').select('cliente_id,inicio').eq('status', 'concluido').order('inicio', { ascending: false }).limit(10000);
  const ultima = {};
  (ult || []).forEach((a) => { if (a.cliente_id && !ultima[a.cliente_id]) ultima[a.cliente_id] = a.inicio; });
  const mesAtual = new Date().getMonth() + 1;
  const aniv = (clientes || []).filter((c) => c.nascimento && Number(c.nascimento.slice(5, 7)) === mesAtual)
    .sort((a, b) => a.nascimento.slice(8) - b.nascimento.slice(8));
  const limite = new Date(Date.now() - 60 * 864e5);
  const sumidos = (clientes || []).filter((c) => ultima[c.id] && new Date(ultima[c.id]) < limite)
    .sort((a, b) => new Date(ultima[b.id]) - new Date(ultima[a.id])).slice(0, 100);
  const M = msgs();
  const linha = (c, txt, k) => `<div class="item"><div class="principal"><b>${esc(c.nome)}</b><small>${esc(txt)}</small></div>
    ${c.telefone ? `<a class="btn zap peq" target="_blank" href="${linkWhats(c.telefone, preencher(M[k], { cliente: c.nome.split(' ')[0] }))}">Enviar</a>` : ''}</div>`;
  box.innerHTML = `<div class="grade2">
    <div class="card"><h2>🎂 Aniversariantes do mês</h2><div class="lista">${aniv.map((c) => linha(c, 'Dia ' + c.nascimento.slice(8, 10), 'aniversario')).join('')
      || '<p class="vazio">Ninguém faz aniversário este mês (ou falta cadastrar a data de nascimento).</p>'}</div></div>
    <div class="card"><h2>👋 Sumidos há mais de 60 dias</h2><div class="lista">${sumidos.map((c) => linha(c, 'Última visita: ' + dataBR(ultima[c.id]), 'saudade')).join('')
      || '<p class="vazio">Nenhum cliente sumido. Ótimo sinal! 💚</p>'}</div></div></div>`;
}

async function mensagens(box) {
  const M = msgs();
  box.innerHTML = `<div class="card"><h2>Mensagens prontas</h2>
    <p class="peq suave">Use as variáveis: <code>{cliente}</code> <code>{servico}</code> <code>{data}</code> <code>{hora}</code> <code>{profissional}</code> <code>{negocio}</code> <code>{link}</code> <code>{endereco}</code> · no cartão fidelidade também <code>{selos}</code> <code>{meta}</code> <code>{faltam}</code> <code>{premio}</code></p>
    <form id="f-msg">${Object.keys(MENSAGENS_PADRAO).map((k) => `<label>${NOMES[k]}</label><textarea name="${k}" rows="3">${esc(M[k])}</textarea>`).join('')}
    <div class="acoes mt"><button class="btn" type="submit">Salvar mensagens</button><button class="btn sec" type="button" id="padrao">Restaurar padrão</button></div></form></div>`;
  $('#f-msg').onsubmit = async (e) => {
    e.preventDefault();
    if (!podeEditar()) return;
    const dados = Object.fromEntries(new FormData(e.target));
    const { error } = await sb.from('negocios').update({ mensagens: dados }).eq('id', S.neg.id);
    if (error) return toast(erroAmigavel(error), 'erro');
    await carregarNegocio(); toast('Mensagens salvas.');
  };
  $('#padrao').onclick = async () => {
    if (!podeEditar()) return;
    await sb.from('negocios').update({ mensagens: {} }).eq('id', S.neg.id);
    await carregarNegocio(); mensagens(box);
  };
}

async function automatico(box) {
  if (!ehPro()) {
    box.innerHTML = travaPro('Lembretes automáticos no WhatsApp',
      'No plano Profissional, o Marcaí manda o lembrete sozinho pelo WhatsApp oficial do seu negócio, sem você tocar em nada. Cada lembrete custa cerca de R$ 0,035, pago direto à Meta.');
    return;
  }
  const { data } = await sb.from('whatsapp_config').select('*').eq('negocio_id', S.neg.id).maybeSingle();
  const c = data || { ativo: false, template: 'lembrete_agendamento', idioma: 'pt_BR', horas_antes: 24 };
  box.innerHTML = `<div class="grade2">
    <div class="card"><h2>Envio automático de lembretes</h2>
      <p class="peq suave">Usa a <b>API oficial do WhatsApp</b> (Meta) com o número do seu negócio. Sem risco de bloqueio. Siga o <a href="/tutorial-whatsapp.html" target="_blank">tutorial passo a passo</a> (uns 20 minutos, só uma vez).</p>
      <form id="f-wa">
        <label class="check"><input type="checkbox" name="ativo" ${c.ativo ? 'checked' : ''}> <b>Ligar lembretes automáticos</b></label>
        <label>ID do número de telefone (Phone number ID)</label><input name="phone_number_id" value="${esc(c.phone_number_id || '')}" placeholder="Ex.: 123456789012345" inputmode="numeric">
        <label>Token de acesso permanente</label><input name="token" type="password" value="${esc(c.token || '')}" placeholder="EAAG…" autocomplete="off">
        <div class="linha"><div><label>Nome do modelo aprovado</label><input name="template" value="${esc(c.template)}"></div>
          <div><label>Enviar quantas horas antes</label><select name="horas_antes">${[2, 3, 6, 12, 24, 48].map((h) => `<option value="${h}" ${Number(c.horas_antes) === h ? 'selected' : ''}>${h} horas antes</option>`).join('')}</select></div></div>
        <button class="btn mt" type="submit">Salvar</button>
      </form>
      ${c.ultimo_erro ? `<p class="msg erro">Último erro: ${esc(c.ultimo_erro)}</p>` : ''}
    </div>
    <div class="card"><h2>Testar envio</h2>
      <p class="peq suave">Depois de salvar, mande um teste para o seu próprio WhatsApp.</p>
      <label>Seu WhatsApp</label><input id="tel-teste" inputmode="tel" value="${esc(telBR(S.neg.telefone || ''))}">
      <button class="btn zap mt" id="testar">Enviar mensagem de teste</button>
      <h3 class="mt">Texto do modelo (para cadastrar na Meta)</h3>
      <p class="peq" style="background:#f4f7f6;padding:12px;border-radius:10px;white-space:pre-wrap">Olá, {{1}}! Lembrete do seu horário no {{2}}: dia {{3}} às {{4}} ({{5}}). Se precisar remarcar, responda esta mensagem.</p>
      <p class="peq suave">Categoria: <b>Utilidade</b> · Idioma: <b>Português (BR)</b> · Nome: <b>lembrete_agendamento</b></p>
    </div></div>`;
  $('#f-wa').onsubmit = async (e) => {
    e.preventDefault();
    if (!podeEditar()) return;
    const f = e.target;
    const linha = { negocio_id: S.neg.id, ativo: f.ativo.checked, phone_number_id: f.phone_number_id.value.trim() || null, token: f.token.value.trim() || null,
      template: f.template.value.trim() || 'lembrete_agendamento', horas_antes: Number(f.horas_antes.value), atualizado_em: new Date().toISOString() };
    if (linha.ativo && (!linha.phone_number_id || !linha.token)) return toast('Preencha o ID do número e o token para ligar.', 'erro');
    const { error } = await sb.from('whatsapp_config').upsert(linha);
    if (error) return toast(erroAmigavel(error), 'erro');
    toast(linha.ativo ? 'Lembretes automáticos ligados! ✅' : 'Configuração salva.');
  };
  $('#testar').onclick = async () => {
    const b = $('#testar'); b.disabled = true; b.textContent = 'Enviando…';
    try {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch('/api/whatsapp/teste', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ telefone: $('#tel-teste').value }) });
      const j = await r.json();
      toast(j.ok ? 'Mensagem enviada! Confira seu WhatsApp.' : j.erro, j.ok ? 'ok' : 'erro');
    } catch { toast('Não foi possível falar com o servidor.', 'erro'); }
    b.disabled = false; b.textContent = 'Enviar mensagem de teste';
  };
}
