// Painel do dono do Marcaí: todos os assinantes, faturamento e ações manuais.
import { sb, $, $$, esc, moeda, dataBR, toast, modal, confirmar, linkWhats, SEGMENTOS, LOGO, telBR, erroAmigavel } from './core.js';

$('#logo').innerHTML = LOGO + ' <span class="tag" style="margin-left:6px">Admin</span>';
$('#sair').onclick = async () => { await sb.auth.signOut(); location.replace('/index.html'); };
const box = $('#adm');
const { data: { session } } = await sb.auth.getSession();
if (!session) location.replace('/index.html');

const PRECO = { essencial: { mensal: 39.9, anual: 397 }, profissional: { mensal: 59.9, anual: 597 } };
const ST = { teste: 'Teste', ativo: 'Ativo', atrasado: 'Atrasado', bloqueado: 'Bloqueado', cancelado: 'Cancelado' };
const COR = { teste: 'online', ativo: 'confirmado', atrasado: 'faltou', bloqueado: 'cancelado', cancelado: 'cancelado' };
let todos = [], filtro = 'todos', busca = '';

async function carregar() {
  const { data, error } = await sb.rpc('admin_listar');
  if (error) {
    box.innerHTML = `<div class="card bloqueio"><div class="ic-grande">🔒</div><h2>Acesso restrito</h2><p class="suave">${esc(error.message.includes('negado') ? 'Sua conta não é administradora. Rode o comando do passo "Tornar-se administrador" no Supabase.' : error.message)}</p></div>`;
    return;
  }
  todos = data || [];
  desenhar();
}

function desenhar() {
  const ativos = todos.filter((n) => ['ativo', 'atrasado', 'cancelado'].includes(n.status) && n.liberado);
  const mrr = ativos.reduce((s, n) => s + (n.ciclo === 'anual' ? PRECO[n.plano].anual / 12 : PRECO[n.plano].mensal), 0);
  const conta = (st) => todos.filter((n) => n.status === st).length;
  const testes = todos.filter((n) => n.status === 'teste');
  const conv = todos.filter((n) => n.status !== 'teste').length ? Math.round((ativos.length / todos.filter((n) => n.status !== 'teste').length) * 100) : 0;
  const lista = todos.filter((n) => (filtro === 'todos' || n.status === filtro) &&
    (!busca || `${n.nome} ${n.email} ${n.telefone} ${n.slug}`.toLowerCase().includes(busca)));

  box.innerHTML = `
    <div class="grade">
      <div class="card kpi"><div class="rot">Receita mensal recorrente</div><div class="val">${moeda(mrr)}</div><div class="det">${ativos.length} assinantes pagantes</div></div>
      <div class="card kpi"><div class="rot">Em teste grátis</div><div class="val">${testes.length}</div><div class="det">${testes.filter((n) => new Date(n.teste_ate) - Date.now() < 2 * 864e5).length} terminam em até 2 dias</div></div>
      <div class="card kpi"><div class="rot">Atrasados / bloqueados</div><div class="val">${conta('atrasado')} / ${conta('bloqueado')}</div><div class="det">${conta('cancelado')} cancelados</div></div>
      <div class="card kpi"><div class="rot">Conversão do teste</div><div class="val">${conv}%</div><div class="det">${todos.length} contas no total</div></div>
    </div>
    <div class="card secao">
      <div class="topo" style="margin-bottom:10px"><h2>Assinantes</h2><input type="search" id="busca" placeholder="Buscar nome, e-mail, telefone…" style="max-width:320px" value="${esc(busca)}"></div>
      <div class="abas-int">${['todos', 'teste', 'ativo', 'atrasado', 'bloqueado', 'cancelado'].map((f) =>
        `<button data-f="${f}" class="${filtro === f ? 'ativa' : ''}">${f === 'todos' ? 'Todos' : ST[f]} (${f === 'todos' ? todos.length : conta(f)})</button>`).join('')}</div>
      <div class="rolagem"><table class="tab"><thead><tr><th>Negócio</th><th>Plano</th><th>Situação</th><th>Validade</th><th>Uso (30d)</th><th>Desde</th></tr></thead>
      <tbody>${lista.map((n) => `<tr data-id="${n.id}" style="cursor:pointer">
        <td><b>${esc(n.nome)}</b><br><small class="suave">${esc(SEGMENTOS[n.segmento]?.ic || '')} ${esc(n.email || '')}</small></td>
        <td>${n.plano === 'profissional' ? 'Profissional' : 'Essencial'}<br><small class="suave">${n.ciclo}</small></td>
        <td><span class="tag ${COR[n.status]}">${ST[n.status]}</span></td>
        <td>${n.status === 'teste' ? 'até ' + dataBR(n.teste_ate) : n.pago_ate ? 'pago até ' + dataBR(n.pago_ate) : '—'}${n.bloqueado_em ? `<br><small class="suave">bloq. ${dataBR(n.bloqueado_em)}</small>` : ''}</td>
        <td>${n.agendamentos_30d} agend. · ${n.profissionais} prof.</td><td>${dataBR(n.criado_em)}</td></tr>`).join('')
        || '<tr><td colspan="6" class="vazio">Nenhum assinante neste filtro.</td></tr>'}</tbody></table></div></div>`;
  $('#busca').oninput = (e) => { busca = e.target.value.toLowerCase(); const p = e.target.selectionStart; desenhar(); const i = $('#busca'); i.focus(); i.setSelectionRange(p, p); };
  $$('[data-f]').forEach((b) => (b.onclick = () => { filtro = b.dataset.f; desenhar(); }));
  $$('tr[data-id]').forEach((tr) => (tr.onclick = () => editar(todos.find((n) => n.id === tr.dataset.id))));
}

async function editar(n) {
  const r = await modal(n.nome, `
    <p class="suave" style="margin-top:10px">${esc(n.email || '')} · ${esc(telBR(n.telefone) || 'sem telefone')}<br>
      Link: <a href="/a/${esc(n.slug)}" target="_blank">/a/${esc(n.slug)}</a>${n.pg_assinatura ? ` · Mercado Pago: ${esc(n.pg_assinatura)}` : ''}</p>
    <div class="acoes">${n.telefone ? `<a class="btn zap peq" target="_blank" href="${linkWhats(n.telefone, `Olá! Aqui é do Marcaí. `)}">WhatsApp</a>` : ''}
      <button type="button" class="btn sec peq" data-d="7">+7 dias</button><button type="button" class="btn sec peq" data-d="30">+30 dias</button><button type="button" class="btn sec peq" data-d="365">+1 ano</button></div>
    <div class="linha"><div><label>Plano</label><select name="plano"><option value="essencial" ${n.plano === 'essencial' ? 'selected' : ''}>Essencial</option><option value="profissional" ${n.plano === 'profissional' ? 'selected' : ''}>Profissional</option></select></div>
      <div><label>Situação</label><select name="status">${Object.entries(ST).map(([k, t]) => `<option value="${k}" ${n.status === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    <div class="linha"><div><label>Teste grátis até</label><input type="date" name="teste_ate" value="${n.teste_ate ? n.teste_ate.slice(0, 10) : ''}"></div>
      <div><label>Pago até</label><input type="date" name="pago_ate" value="${n.pago_ate || ''}"></div></div>
    <label>Anotações internas</label><textarea name="obs" rows="2">${esc(n.obs_admin || '')}</textarea>`, {
    extras: '<button type="button" class="btn perigo" id="excluir">Excluir conta</button>',
    onOpen: (form, fechar) => {
      $$('[data-d]', form).forEach((b) => (b.onclick = async () => {
        const { error } = await sb.rpc('admin_estender', { p_id: n.id, p_dias: Number(b.dataset.d) });
        toast(error ? error.message : `+${b.dataset.d} dias liberados.`, error ? 'erro' : 'ok');
        fechar('ok');
      }));
      $('#excluir', form).onclick = () => fechar('excluir');
    },
  });
  if (r === 'excluir') {
    if (!(await confirmar(`Apagar DEFINITIVAMENTE a conta "${n.nome}" e todos os dados? Não dá para desfazer.`, 'Apagar tudo'))) return;
    const { error } = await sb.rpc('admin_excluir', { p_id: n.id });
    toast(error ? error.message : 'Conta apagada.', error ? 'erro' : 'ok');
  } else if (r && r !== 'ok') {
    const { error } = await sb.rpc('admin_atualizar', {
      p_id: n.id, p_plano: r.plano, p_status: r.status, p_pago_ate: r.pago_ate || null,
      p_teste_ate: r.teste_ate ? new Date(r.teste_ate + 'T23:59:00').toISOString() : null, p_obs: r.obs || null,
    });
    toast(error ? erroAmigavel(error) : 'Assinante atualizado.', error ? 'erro' : 'ok');
  }
  carregar();
}

carregar();
