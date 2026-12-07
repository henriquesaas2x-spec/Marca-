// Financeiro: caixa do mês, contas a pagar/receber, comissões e relatórios.
import { sb, $, $$, esc, moeda, hojeISO, toast, modal, confirmar, dataBR, FORMAS, STATUS, erroAmigavel } from './core.js';
import { S, ehPro, podeEditar, profPorId, servPorId, travaPro, htmlSelect, tela } from './estado.js';
import { baixarCSV } from './cadastros.js';

let mes = hojeISO().slice(0, 7);
let aba = 'caixa';
const CATS_SAIDA = ['Aluguel', 'Produtos', 'Salários', 'Comissões', 'Contas (luz, água, internet)', 'Marketing', 'Impostos', 'Outros'];
const CATS_ENTRADA = ['Atendimentos', 'Venda de produtos', 'Pacotes', 'Outros'];

const limitesMes = (m) => {
  const [a, mm] = m.split('-').map(Number);
  const fim = new Date(a, mm, 0).getDate();
  return [`${m}-01`, `${m}-${String(fim).padStart(2, '0')}`];
};
const nomeMes = (m) => new Date(m + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
const trocaMes = (m, n) => { const d = new Date(m + '-15T12:00:00'); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7); };

export async function telaFinanceiro() {
  tela().innerHTML = `
    <div class="topo"><h1>Financeiro</h1><div class="acoes">
      <button class="btn sec peq" id="m-ant">‹</button><b style="min-width:150px;text-align:center;display:inline-block" id="m-nome"></b>
      <button class="btn sec peq" id="m-prox">›</button></div></div>
    <div class="abas-int">${[['caixa', 'Caixa'], ['contas', 'Contas a pagar/receber'], ['comissoes', 'Comissões'], ['relatorios', 'Relatórios']]
      .map(([k, t]) => `<button data-aba="${k}" class="${aba === k ? 'ativa' : ''}">${t}${k !== 'caixa' && !ehPro() ? ' 🔒' : ''}</button>`).join('')}</div>
    <div id="fin"></div>`;
  $('#m-ant').onclick = () => { mes = trocaMes(mes, -1); desenhar(); };
  $('#m-prox').onclick = () => { mes = trocaMes(mes, 1); desenhar(); };
  $$('.abas-int button').forEach((b) => (b.onclick = () => {
    aba = b.dataset.aba;
    $$('.abas-int button').forEach((x) => x.classList.toggle('ativa', x === b));
    desenhar();
  }));
  desenhar();
}

async function desenhar() {
  $('#m-nome').textContent = nomeMes(mes);
  const box = $('#fin');
  box.innerHTML = '<p class="vazio">Carregando…</p>';
  if (aba !== 'caixa' && !ehPro()) {
    box.innerHTML = travaPro({ contas: 'Contas a pagar e receber', comissoes: 'Comissões automáticas', relatorios: 'Relatórios completos' }[aba],
      'Controle de contas futuras, cálculo automático da comissão de cada profissional e relatórios de faturamento, faltas e ticket médio fazem parte do plano Profissional.');
    return;
  }
  if (aba === 'caixa') return caixa(box);
  if (aba === 'contas') return contas(box);
  if (aba === 'comissoes') return comissoes(box);
  return relatorios(box);
}

// ------------------------------------------------------------------ CAIXA
async function caixa(box) {
  const [ini, fim] = limitesMes(mes);
  const { data, error } = await sb.from('lancamentos').select('*').gte('data', ini).lte('data', fim).eq('pago', true).order('data', { ascending: false }).order('criado_em', { ascending: false });
  if (error) throw error;
  const l = data || [];
  const ent = l.filter((x) => x.tipo === 'entrada').reduce((s, x) => s + Number(x.valor), 0);
  const sai = l.filter((x) => x.tipo === 'saida').reduce((s, x) => s + Number(x.valor), 0);
  const porForma = {};
  l.filter((x) => x.tipo === 'entrada').forEach((x) => { porForma[x.forma || 'outro'] = (porForma[x.forma || 'outro'] || 0) + Number(x.valor); });
  box.innerHTML = `
    <div class="grade">
      <div class="card kpi"><div class="rot">Entradas</div><div class="val valor-ent">${moeda(ent)}</div></div>
      <div class="card kpi"><div class="rot">Saídas</div><div class="val valor-sai">${moeda(sai)}</div></div>
      <div class="card kpi"><div class="rot">Saldo do mês</div><div class="val">${moeda(ent - sai)}</div></div>
    </div>
    <p class="peq suave mt">${Object.entries(porForma).map(([k, v]) => `${FORMAS[k] || k}: <b>${moeda(v)}</b>`).join(' · ') || ''}</p>
    <div class="card mt">
      <div class="topo" style="margin-bottom:6px"><h2>Movimentações</h2><div class="acoes">
        <button class="btn contorno peq" id="csv">Exportar</button>
        <button class="btn sec peq" id="nova-saida">− Saída</button><button class="btn peq" id="nova-entrada">+ Entrada</button></div></div>
      <p class="peq suave" style="margin-top:0">Atendimentos marcados como pagos entram aqui automaticamente.</p>
      <div class="rolagem"><table class="tab"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Forma</th><th class="direita">Valor</th></tr></thead>
      <tbody>${l.map((x) => `<tr class="${x.agendamento_id ? '' : 'clicavel'}" data-id="${x.id}" style="${x.agendamento_id ? '' : 'cursor:pointer'}">
        <td>${dataBR(x.data)}</td><td>${esc(x.descricao)}</td><td>${esc(x.categoria || '')}</td><td>${esc(FORMAS[x.forma] || x.forma || '')}</td>
        <td class="direita ${x.tipo === 'entrada' ? 'valor-ent' : 'valor-sai'}">${x.tipo === 'entrada' ? '' : '−'}${moeda(x.valor)}</td></tr>`).join('')
        || '<tr><td colspan="5" class="vazio">Nenhuma movimentação neste mês.</td></tr>'}</tbody></table></div></div>`;
  $('#nova-entrada').onclick = () => lancar({ tipo: 'entrada' });
  $('#nova-saida').onclick = () => lancar({ tipo: 'saida' });
  $('#csv').onclick = () => baixarCSV(`caixa-${mes}.csv`, [['Data', 'Tipo', 'Descrição', 'Categoria', 'Forma', 'Valor'],
    ...l.map((x) => [x.data, x.tipo, x.descricao, x.categoria, FORMAS[x.forma] || x.forma, String(x.valor).replace('.', ',')])]);
  $$('tr.clicavel').forEach((tr) => (tr.onclick = () => lancar(l.find((x) => x.id === tr.dataset.id))));
}

async function lancar(x) {
  if (!podeEditar()) return;
  const cats = x.tipo === 'saida' ? CATS_SAIDA : CATS_ENTRADA;
  const futuro = x.pago === false;
  const r = await modal(x.id ? 'Editar lançamento' : x.tipo === 'saida' ? 'Nova saída' : 'Nova entrada', `
    <label>Descrição</label><input name="descricao" required value="${esc(x.descricao || '')}" placeholder="${x.tipo === 'saida' ? 'Ex.: Compra de produtos' : 'Ex.: Venda de shampoo'}">
    <div class="linha"><div><label>Valor (R$)</label><input name="valor" type="number" step="0.01" min="0" required value="${x.valor ?? ''}"></div>
      <div><label>${futuro ? 'Vencimento' : 'Data'}</label><input name="data" type="date" required value="${x.data || hojeISO()}"></div></div>
    <div class="linha"><div><label>Categoria</label>${htmlSelect('categoria', cats.map((c) => [c, c]), x.categoria || cats[0])}</div>
      <div><label>Forma</label>${htmlSelect('forma', Object.entries(FORMAS), x.forma || 'pix')}</div></div>
    ${ehPro() ? `<label class="check"><input type="checkbox" name="pendente" ${futuro ? 'checked' : ''}> Ainda não foi ${x.tipo === 'saida' ? 'paga' : 'recebida'} (conta futura)</label>` : ''}`,
  { extras: x.id ? '<button type="button" class="btn perigo" id="del">Excluir</button>' : '',
    onOpen: (form, fechar) => $('#del', form)?.addEventListener('click', () => fechar({ apagar: true })) });
  if (!r) return;
  let error;
  if (r.apagar) ({ error } = await sb.from('lancamentos').delete().eq('id', x.id));
  else {
    const linha = { tipo: x.tipo, descricao: r.descricao, valor: Number(r.valor), data: r.data, categoria: r.categoria, forma: r.forma, pago: !r.pendente };
    ({ error } = x.id ? await sb.from('lancamentos').update(linha).eq('id', x.id) : await sb.from('lancamentos').insert({ ...linha, negocio_id: S.neg.id }));
  }
  if (error) return toast(erroAmigavel(error), 'erro');
  toast('Financeiro atualizado.');
  desenhar();
}

// ------------------------------------------------------------------ CONTAS
async function contas(box) {
  const { data, error } = await sb.from('lancamentos').select('*').eq('pago', false).order('data');
  if (error) throw error;
  const l = data || [];
  const hoje = hojeISO();
  const pagar = l.filter((x) => x.tipo === 'saida'), receber = l.filter((x) => x.tipo === 'entrada');
  const bloco = (titulo, itens, tipo) => `
    <div class="card"><div class="topo" style="margin-bottom:6px"><h2>${titulo}</h2><button class="btn peq" data-novo="${tipo}">+ Adicionar</button></div>
      <p class="peq suave" style="margin-top:0">Total: <b>${moeda(itens.reduce((s, x) => s + Number(x.valor), 0))}</b></p>
      <div class="lista">${itens.map((x) => `<div class="item"><div class="principal"><b>${esc(x.descricao)}</b>
        <small style="${x.data < hoje ? 'color:var(--erro);font-weight:700' : ''}">${x.data < hoje ? 'Vencida em' : 'Vence'} ${dataBR(x.data)} · ${esc(x.categoria || '')}</small></div>
        <b>${moeda(x.valor)}</b><button class="btn ok peq" data-baixa="${x.id}">${tipo === 'saida' ? 'Paguei' : 'Recebi'}</button>
        <button class="btn sec peq" data-edit="${x.id}">Editar</button></div>`).join('') || '<p class="vazio">Nada pendente. 👏</p>'}</div></div>`;
  box.innerHTML = `<div class="grade2">${bloco('A pagar', pagar, 'saida')}${bloco('A receber', receber, 'entrada')}</div>`;
  $$('[data-novo]').forEach((b) => (b.onclick = () => lancar({ tipo: b.dataset.novo, pago: false })));
  $$('[data-edit]').forEach((b) => (b.onclick = () => lancar(l.find((x) => x.id === b.dataset.edit))));
  $$('[data-baixa]').forEach((b) => (b.onclick = async () => {
    if (!podeEditar()) return;
    const { error } = await sb.from('lancamentos').update({ pago: true, data: hojeISO() }).eq('id', b.dataset.baixa);
    if (error) return toast(erroAmigavel(error), 'erro');
    toast('Baixa registrada no caixa.'); desenhar();
  }));
}

// ------------------------------------------------------------------ COMISSÕES
async function agendamentosDoMes() {
  const [ini, fim] = limitesMes(mes);
  const { data, error } = await sb.from('agendamentos').select('*, servicos(nome)')
    .gte('inicio', new Date(ini + 'T00:00:00').toISOString()).lte('inicio', new Date(fim + 'T23:59:59').toISOString());
  if (error) throw error;
  return data || [];
}

async function comissoes(box) {
  const ags = (await agendamentosDoMes()).filter((a) => a.status === 'concluido');
  const por = {};
  ags.forEach((a) => {
    const k = a.profissional_id || 'sem';
    por[k] = por[k] || { qtd: 0, total: 0 };
    por[k].qtd++; por[k].total += Number(a.preco);
  });
  const linhas = Object.entries(por).map(([id, v]) => {
    const p = profPorId(id);
    const pct = Number(p?.comissao_pct || 0);
    return { nome: p?.nome || 'Sem profissional', ...v, pct, com: v.total * pct / 100 };
  }).sort((a, b) => b.total - a.total);
  const totalCom = linhas.reduce((s, x) => s + x.com, 0);
  box.innerHTML = `<div class="card"><h2>Comissões do mês</h2>
    <p class="peq suave">Calculado sobre os atendimentos <b>concluídos</b>, usando a porcentagem de cada profissional (em Profissionais).</p>
    <div class="rolagem"><table class="tab"><thead><tr><th>Profissional</th><th>Atendimentos</th><th>Produção</th><th>%</th><th class="direita">Comissão</th></tr></thead>
    <tbody>${linhas.map((x) => `<tr><td><b>${esc(x.nome)}</b></td><td>${x.qtd}</td><td>${moeda(x.total)}</td><td>${x.pct}%</td><td class="direita"><b>${moeda(x.com)}</b></td></tr>`).join('')
      || '<tr><td colspan="5" class="vazio">Nenhum atendimento concluído neste mês.</td></tr>'}</tbody></table></div>
    <p class="mt"><b>Total a pagar em comissões: ${moeda(totalCom)}</b></p>
    ${totalCom > 0 ? '<button class="btn sec" id="lancar-com">Lançar comissões como contas a pagar</button>' : ''}</div>`;
  $('#lancar-com')?.addEventListener('click', async () => {
    if (!podeEditar()) return;
    if (!(await confirmar('Criar uma conta a pagar para cada profissional com o valor da comissão deste mês?'))) return;
    const ult = limitesMes(mes)[1];
    const { error } = await sb.from('lancamentos').insert(linhas.filter((x) => x.com > 0).map((x) => ({
      negocio_id: S.neg.id, tipo: 'saida', descricao: `Comissão ${x.nome} — ${nomeMes(mes)}`, categoria: 'Comissões', valor: Math.round(x.com * 100) / 100, data: ult, pago: false, forma: 'pix',
    })));
    toast(error ? erroAmigavel(error) : 'Comissões lançadas em Contas a pagar.', error ? 'erro' : 'ok');
  });
}

// ------------------------------------------------------------------ RELATÓRIOS
async function relatorios(box) {
  const ags = await agendamentosDoMes();
  const conc = ags.filter((a) => a.status === 'concluido');
  const faltas = ags.filter((a) => a.status === 'faltou').length;
  const canc = ags.filter((a) => a.status === 'cancelado').length;
  const online = ags.filter((a) => a.origem === 'online').length;
  const fat = conc.reduce((s, a) => s + Number(a.preco), 0);
  const ticket = conc.length ? fat / conc.length : 0;
  const agrupa = (fn) => {
    const m = {};
    conc.forEach((a) => { const k = fn(a); m[k] = m[k] || { qtd: 0, v: 0 }; m[k].qtd++; m[k].v += Number(a.preco); });
    return Object.entries(m).sort((a, b) => b[1].v - a[1].v);
  };
  const barras = (lista) => {
    const max = Math.max(1, ...lista.map(([, x]) => x.v));
    return lista.map(([k, x]) => `<div class="mb"><div style="display:flex;justify-content:space-between;font-size:14px"><span>${esc(k)} <span class="suave">(${x.qtd})</span></span><b>${moeda(x.v)}</b></div>
      <div class="barra-prog"><i style="width:${(x.v / max) * 100}%"></i></div></div>`).join('') || '<p class="suave">Sem dados no mês.</p>';
  };
  const porDia = {};
  conc.forEach((a) => { const d = new Date(a.inicio).toLocaleDateString('pt-BR', { weekday: 'long' }); porDia[d] = (porDia[d] || 0) + 1; });
  const melhorDia = Object.entries(porDia).sort((a, b) => b[1] - a[1])[0];
  box.innerHTML = `
    <div class="grade">
      <div class="card kpi"><div class="rot">Faturamento (concluídos)</div><div class="val">${moeda(fat)}</div><div class="det">${conc.length} atendimentos</div></div>
      <div class="card kpi"><div class="rot">Ticket médio</div><div class="val">${moeda(ticket)}</div></div>
      <div class="card kpi"><div class="rot">Taxa de faltas</div><div class="val">${ags.length ? Math.round((faltas / ags.length) * 100) : 0}%</div><div class="det">${faltas} faltas · ${canc} cancelados</div></div>
      <div class="card kpi"><div class="rot">Agendados pelo link</div><div class="val">${online}</div><div class="det">${melhorDia ? `Dia mais forte: ${esc(melhorDia[0])}` : ''}</div></div>
    </div>
    <div class="grade2 secao">
      <div class="card"><h2>Por serviço</h2>${barras(agrupa((a) => a.servicos?.nome || 'Outro'))}</div>
      <div class="card"><h2>Por profissional</h2>${barras(agrupa((a) => profPorId(a.profissional_id)?.nome || 'Sem profissional'))}</div>
    </div>`;
}
