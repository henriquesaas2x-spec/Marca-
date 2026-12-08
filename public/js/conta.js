// Assinatura (planos, pagamento pelo Mercado Pago, faturas) e Configurações do negócio.
import { sb, $, $$, esc, moeda, dataBR, toast, confirmar, SEGMENTOS, CORES, erroAmigavel, telBR, pixel } from './core.js';
import { S, podeEditar, carregarNegocio, linkAgendamento, tela, fidCfg, cartaoHTML } from './estado.js';
import { baixarCSV } from './cadastros.js';

const PLANOS = {
  essencial: { nome: 'Essencial', mensal: 39.9, anual: 397, itens: ['Até 3 profissionais', 'Agenda e link de agendamento online', 'Clientes com histórico e ficha', 'Caixa (entradas e saídas)', 'Lembretes no WhatsApp com 1 toque', 'Cartão fidelidade e bloqueio de clientes', 'App no celular'] },
  profissional: { nome: 'Profissional', mensal: 59.9, anual: 597, itens: ['Profissionais ilimitados', 'Tudo do Essencial', 'Lembretes automáticos no WhatsApp (API oficial)', 'Comissões automáticas', 'Contas a pagar e receber', 'Relatórios completos'] },
};
const STATUS_TXT = { teste: 'Teste grátis', ativo: 'Ativa', atrasado: 'Pagamento atrasado', bloqueado: 'Bloqueada', cancelado: 'Cancelada' };

export async function telaAssinatura() {
  const n = S.neg;
  let ciclo = n.status === 'teste' ? (localStorage.getItem('marcai_ciclo') || n.ciclo || 'mensal') : (n.ciclo || 'mensal');
  let plano = n.plano || 'essencial';
  const { data: faturas } = await sb.from('faturas').select('*').order('criado_em', { ascending: false }).limit(24);
  const aberta = (faturas || []).find((f) => f.status === 'PENDENTE' && f.link);
  const renovaAuto = n.pg_forma === 'auto' && n.pg_assinatura;
  const validade = n.status === 'teste' ? `Teste grátis até ${dataBR(n.teste_ate)}` : n.pago_ate ? `Pago até ${dataBR(n.pago_ate)}` : '';

  tela().innerHTML = `
    <div class="topo"><h1>Assinatura</h1></div>
    <div class="card"><div class="topo" style="margin:0"><div>
      <span class="suave peq">Situação</span><h2 style="margin:2px 0">${STATUS_TXT[n.status] || n.status} · Plano ${PLANOS[n.plano].nome} ${n.ciclo === 'anual' ? '(anual)' : '(mensal)'}</h2>
      <span class="suave">${esc(validade)}</span></div>
      ${aberta ? `<a class="btn acento" href="${esc(aberta.link)}" target="_blank">Concluir pagamento (${moeda(aberta.valor)})</a>` : ''}</div>
      ${renovaAuto ? `<p class="peq mt">💳 Renovação automática no cartão ligada. <button class="btn contorno peq" id="cancelar-auto">Cancelar renovação</button></p>` : ''}</div>

    <div class="secao"><h2>${n.status === 'teste' ? 'Escolha seu plano' : 'Renovar ou mudar de plano'}</h2>
      <div class="ciclos"><button data-c="mensal">Mensal</button><button data-c="anual">Anual <span class="eco">2 meses grátis</span></button></div>
      <div class="planos" id="planos"></div>
      <div class="card mt" style="max-width:560px">
        <label>Como prefere pagar?</label>
        <label class="opcao-pg"><input type="radio" name="forma" value="avulso" checked>
          <span><b>Pix, boleto ou cartão</b><small id="txt-avulso"></small></span></label>
        <label class="opcao-pg"><input type="radio" name="forma" value="auto">
          <span><b>Cartão com renovação automática</b><small>Cobra sozinho todo período no cartão. Cancele quando quiser.</small></span></label>
        <div id="box-email" class="oculto"><label for="email-mp">E-mail da sua conta Mercado Pago</label>
          <input id="email-mp" type="email" value="${esc(S.user?.email || n.email || '')}">
          <p class="ajuda">Use o mesmo e-mail com que você vai entrar no Mercado Pago para pagar.</p></div>
        <button class="btn bloco mt" id="assinar"></button>
        <p class="peq suave mt">Pagamento processado com segurança pelo Mercado Pago. A liberação é automática assim que o pagamento é aprovado (Pix e cartão: na hora; boleto: até 2 dias úteis).
        ${n.status === 'teste' ? 'Os dias que restam do seu teste grátis são somados ao período pago.' : 'Se ainda tiver dias pagos, o novo período é somado a eles.'}</p>
      </div></div>

    <div class="card secao"><h2>Histórico de faturas</h2><div class="rolagem"><table class="tab"><thead><tr><th>Vencimento</th><th>Valor</th><th>Situação</th><th></th></tr></thead>
      <tbody>${(faturas || []).map((f) => `<tr><td>${f.vencimento ? dataBR(f.vencimento) : '—'}</td><td>${moeda(f.valor)}</td>
        <td>${f.status === 'PAGO' ? '<span class="tag pago">Pago</span>' : f.status === 'PENDENTE' ? '<span class="tag">Aguardando pagamento</span>' : '<span class="tag">' + esc(f.status || '') + '</span>'}</td>
        <td>${f.link ? `<a href="${esc(f.link)}" target="_blank">Ver</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="vazio">Nenhuma fatura ainda.</td></tr>'}</tbody></table></div></div>
    <p class="peq suave mt">Se a assinatura vencer, você tem 3 dias de tolerância. Depois a conta é bloqueada e, após 30 dias bloqueada, os dados são apagados.
      Sem fidelidade: no Pix/boleto, basta não renovar; no cartão automático, use "Cancelar renovação". Antes de sair, use "Exportar meus dados" em Configurações.</p>`;

  const desenhar = () => {
    $$('.ciclos button').forEach((b) => b.classList.toggle('ativa', b.dataset.c === ciclo));
    $('#planos').innerHTML = Object.entries(PLANOS).map(([k, p]) => {
      const preco = ciclo === 'anual' ? `${moeda(p.anual)}<small>/ano</small>` : `${moeda(p.mensal)}<small>/mês</small>`;
      const sub = ciclo === 'anual' ? `equivale a ${moeda(p.anual / 12)}/mês · economize ${moeda(p.mensal * 12 - p.anual)}` : '';
      return `<div class="plano ${plano === k ? 'sel' : ''}" data-p="${k}">${k === 'profissional' ? '<span class="fita">Mais completo</span>' : ''}
        <b>${p.nome}</b><div class="preco">${preco}</div><div class="peq suave">${sub}</div>
        <ul>${p.itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`;
    }).join('');
    $$('.plano').forEach((el) => (el.onclick = () => { plano = el.dataset.p; desenhar(); }));
    const preco = PLANOS[plano][ciclo];
    const forma = $('input[name=forma]:checked').value;
    $('#txt-avulso').textContent = ciclo === 'anual' ? 'Paga uma vez e usa 12 meses. No cartão, em até 12x.' : 'Paga um mês por vez. O app avisa quando estiver perto de vencer.';
    $('#box-email').classList.toggle('oculto', forma !== 'auto');
    $('#assinar').textContent = `${forma === 'auto' ? 'Assinar' : 'Pagar'} ${PLANOS[plano].nome} ${ciclo} — ${moeda(preco)}`;
  };
  $$('input[name=forma]').forEach((r) => (r.onchange = desenhar));
  $$('.ciclos button').forEach((b) => (b.onclick = () => { ciclo = b.dataset.c; desenhar(); }));
  desenhar();

  $('#assinar').onclick = async () => {
    const forma = $('input[name=forma]:checked').value;
    const emailMP = $('#email-mp').value.trim();
    if (forma === 'auto' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailMP)) return toast('Informe o e-mail da sua conta Mercado Pago.', 'erro');
    if (renovaAuto && forma === 'auto' && (plano !== n.plano || ciclo !== n.ciclo) &&
      !(await confirmar(`Trocar a renovação automática para ${PLANOS[plano].nome} ${ciclo} (${moeda(PLANOS[plano][ciclo])})? A atual será cancelada.`))) return;
    const b = $('#assinar'); b.disabled = true; b.textContent = 'Abrindo o Mercado Pago…';
    pixel('InitiateCheckout', { value: PLANOS[plano][ciclo], currency: 'BRL', content_name: `Marcaí ${plano} ${ciclo}` });
    const janela = window.open('', '_blank');
    try {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch('/api/assinar', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ plano, ciclo, forma, emailMP }),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.erro || 'Erro ao gerar a cobrança');
      if (j.url) { if (janela) janela.location = j.url; else location.href = j.url; }
      else janela?.close();
      toast('Pagamento aberto no Mercado Pago. Assim que for aprovado, sua conta é liberada sozinha.');
      await carregarNegocio();
      setTimeout(telaAssinatura, 800);
    } catch (e) {
      janela?.close();
      toast(erroAmigavel(e), 'erro');
      b.disabled = false; desenhar();
    }
  };

  $('#cancelar-auto')?.addEventListener('click', async () => {
    if (!(await confirmar(`Cancelar a renovação automática? Você continua usando até ${n.pago_ate ? dataBR(n.pago_ate) : 'o fim do período pago'}.`, 'Cancelar renovação'))) return;
    try {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch('/api/cancelar', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } });
      const j = await r.json();
      if (!j.ok) throw new Error(j.erro || 'Não foi possível cancelar');
      toast('Renovação automática cancelada.'); await carregarNegocio(); telaAssinatura();
    } catch (e) { toast(erroAmigavel(e), 'erro'); }
  });
}

// ------------------------------------------------------------------ CONFIGURAÇÕES
export async function telaConfig() {
  const n = S.neg, h = n.horario || {}, fid = fidCfg();
  const dias = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  tela().innerHTML = `
    <div class="topo"><h1>Configurações</h1></div>
    <div class="grade2">
      <form class="card" id="f-neg"><h2>Dados do negócio</h2>
        <label>Nome</label><input name="nome" required value="${esc(n.nome)}">
        <label>Segmento</label><input disabled value="${esc(SEGMENTOS[n.segmento]?.nome || '')}">
        <div class="linha"><div><label>WhatsApp</label><input name="telefone" value="${esc(telBR(n.telefone || ''))}"></div>
          <div><label>E-mail</label><input name="email" type="email" value="${esc(n.email || '')}"></div></div>
        <label>Endereço</label><input name="endereco" value="${esc(n.endereco || '')}" placeholder="Rua, número, bairro, cidade">
        <label>Logo do estabelecimento</label>
        <div class="logo-edit"><div class="logo-prev" id="logo-prev">${n.logo ? `<img src="${esc(n.logo)}" alt="">` : 'sem logo'}</div>
          <div><input type="file" id="logo-arq" accept="image/*" class="oculto">
            <button type="button" class="btn sec peq" id="logo-btn">📷 ${n.logo ? 'Trocar logo' : 'Enviar logo'}</button>
            ${n.logo ? '<button type="button" class="btn contorno peq" id="logo-tirar">Remover</button>' : ''}
            <p class="ajuda" style="margin:6px 0 0">Aparece na sua página de agendamento e no menu. Foto quadrada fica melhor.</p></div></div>
        <label>Cor da sua página de agendamento</label>
        <div class="dias-semana">${CORES.map((c) => `<label><input type="radio" name="cor" value="${c}" ${n.cor === c ? 'checked' : ''}><span class="cor-amostra" style="background:${c}"></span></label>`).join('')}</div>
        <button class="btn mt" type="submit">Salvar dados</button>
      </form>
      <form class="card" id="f-hor"><h2>Horário de funcionamento</h2>
        <label>Dias de atendimento</label>
        <div class="dias-semana">${dias.map((d, i) => `<label><input type="checkbox" name="dias" value="${i}" ${(h.dias || []).includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div>
        <div class="linha"><div><label>Abre às</label><input type="time" name="abre" value="${esc(h.abre || '09:00')}" required></div>
          <div><label>Fecha às</label><input type="time" name="fecha" value="${esc(h.fecha || '19:00')}" required></div></div>
        <div class="linha"><div><label>Pausa (almoço) das</label><input type="time" name="pausa_ini" value="${esc(h.pausa_ini || '')}"></div>
          <div><label>até</label><input type="time" name="pausa_fim" value="${esc(h.pausa_fim || '')}"></div></div>
        <div class="linha3"><div><label>Grade base</label><select name="intervalo">${[10, 15, 20, 30, 45, 60].map((m) => `<option value="${m}" ${Number(h.intervalo) === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></div>
          <div><label>Antecedência mínima</label><select name="antecedencia_horas">${[0, 1, 2, 3, 6, 12, 24].map((m) => `<option value="${m}" ${Number(h.antecedencia_horas) === m ? 'selected' : ''}>${m ? m + ' h' : 'nenhuma'}</option>`).join('')}</select></div>
          <div><label>Agenda aberta por</label><select name="agenda_dias">${[7, 14, 30, 60, 90].map((m) => `<option value="${m}" ${Number(h.agenda_dias) === m ? 'selected' : ''}>${m} dias</option>`).join('')}</select></div></div>
        <p class="ajuda">⚡ Horários inteligentes: além da grade, o Marcaí oferece sozinho os encaixes que sobram, como o minuto em que o atendimento anterior termina (ex.: 10:45) ou o horário que cabe certinho antes do próximo, conforme a duração de cada serviço.</p>
        <button class="btn mt" type="submit">Salvar horário</button>
      </form>
    </div>
    <div class="grade2 secao">
      <div class="card"><h2>Agendamento online</h2>
        <label class="check"><input type="checkbox" id="online" ${n.agendamento_online ? 'checked' : ''}> Clientes podem agendar sozinhos pelo link</label>
        <div class="copiar"><input readonly value="${esc(linkAgendamento())}"><button class="btn" id="copiar">Copiar</button></div>
        <div class="acoes mt"><a class="btn contorno peq" target="_blank" href="${esc(linkAgendamento())}">Abrir página</a>
          <a class="btn contorno peq" target="_blank" href="https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=20&data=${encodeURIComponent(linkAgendamento())}">QR Code para imprimir</a></div>
      </div>
      <div class="card"><h2>Seus dados</h2>
        <p class="peq suave">Baixe uma cópia de clientes, agendamentos e financeiro em planilha (abre no Excel e no Google Planilhas).</p>
        <button class="btn sec" id="exportar">Exportar meus dados</button>
        <h3 class="mt">Instalar no celular</h3><p class="peq suave">Use o Marcaí como aplicativo, direto da tela inicial.</p>
        <button class="btn sec" id="instalar">📲 Instalar app</button>
      </div>
    </div>
    <div class="grade2 secao">
      <form class="card" id="f-fid"><h2>🎁 Cartão fidelidade</h2>
        <p class="peq suave">Cada atendimento <b>concluído</b> vale 1 selo. Ao completar o cartão, o cliente ganha o prêmio. Os selos aparecem na ficha do cliente, no agendamento e na página de agendamento online.</p>
        <label class="check"><input type="checkbox" name="ativo" ${fid.ativo ? 'checked' : ''}> Ligar cartão fidelidade</label>
        <div class="linha"><div><label>Selos para completar</label><select name="meta">${[3, 4, 5, 6, 8, 10, 12, 15, 20].map((m) => `<option value="${m}" ${Number(fid.meta) === m ? 'selected' : ''}>${m} atendimentos</option>`).join('')}</select></div>
          <div><label>Prêmio</label><input name="premio" required maxlength="60" value="${esc(fid.premio || '')}" placeholder="Ex.: 1 corte grátis"></div></div>
        <button class="btn mt" type="submit">Salvar cartão</button>
      </form>
      <div class="card"><h2>Como fica para o cliente</h2><div id="fid-prev"></div>
        <p class="peq suave mt">Para mandar o andamento pelo WhatsApp, abra a ficha do cliente e toque em <b>Enviar cartão no WhatsApp</b>.</p></div>
    </div>`;
  const prever = () => {
    const f = new FormData($('#f-fid'));
    const meta = Number(f.get('meta')) || 10;
    $('#fid-prev').innerHTML = cartaoHTML({ selos: Math.max(1, Math.round(meta * 0.6)), meta, premio: f.get('premio') || 'prêmio', completo: false, faltam: meta - Math.max(1, Math.round(meta * 0.6)), resgates: 0 });
  };
  prever();
  $('#f-fid').oninput = prever;
  $('#f-fid').onsubmit = async (e) => {
    e.preventDefault();
    if (!podeEditar()) return;
    const f = new FormData(e.target);
    const { error } = await sb.from('negocios').update({ fidelidade: { ativo: f.get('ativo') === 'on', meta: Number(f.get('meta')), premio: f.get('premio').trim() } }).eq('id', n.id);
    if (error) return toast(erroAmigavel(error), 'erro');
    await carregarNegocio(); toast(f.get('ativo') === 'on' ? 'Cartão fidelidade ligado! 🎁' : 'Cartão fidelidade salvo (desligado).');
  };

  $('#f-neg').onsubmit = async (e) => {
    e.preventDefault();
    if (!podeEditar()) return;
    const f = new FormData(e.target);
    const { error } = await sb.from('negocios').update({
      nome: f.get('nome'), telefone: f.get('telefone') || null, email: f.get('email') || null, endereco: f.get('endereco') || null, cor: f.get('cor') || n.cor,
    }).eq('id', n.id);
    if (error) return toast(erroAmigavel(error), 'erro');
    toast('Dados salvos.'); window.marcaiRecarregar();
  };
  $('#logo-btn').onclick = () => { if (podeEditar()) $('#logo-arq').click(); };
  $('#logo-arq').onchange = async (e) => {
    const arq = e.target.files[0];
    if (!arq) return;
    try {
      const logo = await reduzirImagem(arq, 320);
      const { error } = await sb.from('negocios').update({ logo }).eq('id', n.id);
      if (error) throw error;
      toast('Logo salva! 🎉'); window.marcaiRecarregar();
    } catch (err) { toast(err.message === 'IMG' ? 'Não consegui abrir essa imagem. Tente uma foto JPG ou PNG.' : erroAmigavel(err), 'erro'); }
  };
  $('#logo-tirar')?.addEventListener('click', async () => {
    if (!podeEditar() || !(await confirmar('Remover a logo?', 'Remover'))) return;
    const { error } = await sb.from('negocios').update({ logo: null }).eq('id', n.id);
    if (error) return toast(erroAmigavel(error), 'erro');
    toast('Logo removida.'); window.marcaiRecarregar();
  });
  $('#f-hor').onsubmit = async (e) => {
    e.preventDefault();
    if (!podeEditar()) return;
    const f = new FormData(e.target);
    const novo = {
      dias: f.getAll('dias').map(Number), abre: f.get('abre'), fecha: f.get('fecha'), pausa_ini: f.get('pausa_ini') || null, pausa_fim: f.get('pausa_fim') || null,
      intervalo: Number(f.get('intervalo')), antecedencia_horas: Number(f.get('antecedencia_horas')), agenda_dias: Number(f.get('agenda_dias')), ajustado: true,
    };
    if (novo.fecha <= novo.abre) return toast('O horário de fechar precisa ser depois do de abrir.', 'erro');
    const { error } = await sb.from('negocios').update({ horario: novo }).eq('id', n.id);
    if (error) return toast(erroAmigavel(error), 'erro');
    await carregarNegocio(); toast('Horário salvo.');
  };
  $('#online').onchange = async (e) => {
    if (!podeEditar()) { e.target.checked = !e.target.checked; return; }
    await sb.from('negocios').update({ agendamento_online: e.target.checked }).eq('id', n.id);
    await carregarNegocio(); toast(e.target.checked ? 'Agendamento online ligado.' : 'Agendamento online desligado.');
  };
  $('#copiar').onclick = async () => {
    await navigator.clipboard.writeText(linkAgendamento()).catch(() => {});
    localStorage.setItem('marcai_link_' + n.id, '1');
    toast('Link copiado!');
  };
  $('#instalar').onclick = () => window.marcaiInstalar();
  $('#exportar').onclick = async () => {
    const [c, a, l] = await Promise.all([
      sb.from('clientes').select('*'), sb.from('agendamentos').select('*, clientes(nome), servicos(nome)').order('inicio'), sb.from('lancamentos').select('*').order('data'),
    ]);
    baixarCSV('clientes.csv', [['Nome', 'Telefone', 'E-mail', 'Nascimento', 'Ficha', 'Observações'], ...(c.data || []).map((x) => [x.nome, x.telefone, x.email, x.nascimento, x.ficha, x.obs])]);
    baixarCSV('agendamentos.csv', [['Início', 'Cliente', 'Serviço', 'Status', 'Valor', 'Pago'], ...(a.data || []).map((x) => [new Date(x.inicio).toLocaleString('pt-BR'), x.clientes?.nome, x.servicos?.nome, x.status, String(x.preco).replace('.', ','), x.pago ? 'sim' : 'não'])]);
    baixarCSV('financeiro.csv', [['Data', 'Tipo', 'Descrição', 'Categoria', 'Valor', 'Pago'], ...(l.data || []).map((x) => [x.data, x.tipo, x.descricao, x.categoria, String(x.valor).replace('.', ','), x.pago ? 'sim' : 'não'])]);
    toast('3 planilhas baixadas.');
  };
}

// Reduz a foto no próprio celular (máx. 320 px, recorte quadrado) para ficar leve
function reduzirImagem(arq, lado) {
  return new Promise((ok, falha) => {
    const url = URL.createObjectURL(arq);
    const img = new Image();
    img.onload = () => {
      const m = Math.min(img.width, img.height);
      const cv = document.createElement('canvas'); cv.width = cv.height = Math.min(lado, m);
      cv.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      let d = cv.toDataURL('image/webp', 0.85);
      if (!d.startsWith('data:image/webp')) d = cv.toDataURL('image/png');
      ok(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('IMG')); };
    img.src = url;
  });
}
