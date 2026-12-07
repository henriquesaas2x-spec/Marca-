// Estado compartilhado do app (negócio, listas de apoio) e utilidades de permissão.
import { sb, $, esc, hojeISO, SEGMENTOS, toast } from './core.js';

export const S = {
  user: null,
  neg: null,          // linha da tabela negocios
  profs: [],          // profissionais
  servs: [],          // serviços
  liberado: true,
};

export const seg = () => SEGMENTOS[S.neg?.segmento] || SEGMENTOS.outro;
export const ehPro = () => S.neg?.plano === 'profissional';

export function calcLiberado(n) {
  if (!n) return false;
  const hoje = hojeISO();
  if (n.status === 'teste') return new Date(n.teste_ate) > new Date();
  if (['ativo', 'atrasado', 'cancelado'].includes(n.status)) {
    if (!n.pago_ate) return true;
    const lim = new Date(n.pago_ate + 'T12:00:00'); lim.setDate(lim.getDate() + 3);
    return hojeISO(lim) >= hoje;
  }
  return false;
}

export async function carregarNegocio() {
  const { data, error } = await sb.from('negocios').select('*').eq('dono_id', S.user.id).maybeSingle();
  if (error) throw error;
  S.neg = data;
  S.liberado = calcLiberado(data);
  if (data) document.documentElement.style.setProperty('--cor-negocio', data.cor || '#0f9d8a');
  return data;
}

export async function carregarApoio() {
  const [p, s] = await Promise.all([
    sb.from('profissionais').select('*').order('ordem').order('nome'),
    sb.from('servicos').select('*').order('nome'),
  ]);
  S.profs = p.data || [];
  S.servs = s.data || [];
}

export const profAtivos = () => S.profs.filter((p) => p.ativo);
export const servAtivos = () => S.servs.filter((s) => s.ativo);
export const profPorId = (id) => S.profs.find((p) => p.id === id);
export const servPorId = (id) => S.servs.find((s) => s.id === id);

// Bloqueia ações de gravação quando a conta não está liberada
export function podeEditar() {
  if (S.liberado) return true;
  toast('Sua conta está bloqueada. Regularize a assinatura para voltar a usar.', 'erro');
  location.hash = '#assinatura';
  return false;
}

export function travaPro(titulo, texto) {
  return `<div class="card trava"><div class="ic-grande">🔒</div><h2>${esc(titulo)}</h2>
    <p class="suave">${esc(texto)}</p><a class="btn acento mt" href="#assinatura">Conhecer o plano Profissional</a></div>`;
}

export function linkAgendamento() {
  return `${location.origin}/a/${S.neg.slug}`;
}

// Substitui as variáveis das mensagens prontas
export function preencher(modelo, v) {
  return String(modelo || '')
    .replaceAll('{cliente}', v.cliente || '')
    .replaceAll('{servico}', v.servico || '')
    .replaceAll('{data}', v.data || '')
    .replaceAll('{hora}', v.hora || '')
    .replaceAll('{profissional}', v.profissional || '')
    .replaceAll('{negocio}', S.neg?.nome || '')
    .replaceAll('{link}', linkAgendamento())
    .replaceAll('{endereco}', S.neg?.endereco || '')
    .replaceAll('{selos}', v.selos ?? '')
    .replaceAll('{meta}', v.meta ?? '')
    .replaceAll('{faltam}', v.faltam ?? '')
    .replaceAll('{premio}', v.premio ?? '');
}

// ------------------------------------------------------------ Cartão fidelidade
export const fidCfg = () => ({ ativo: false, meta: 10, premio: '1 atendimento grátis', ...(S.neg?.fidelidade || {}) });

// Selos = atendimentos concluídos − selos já trocados por prêmio
export async function fidelidadeDe(cliente) {
  const cfg = fidCfg();
  if (!cfg.ativo || !cliente?.id) return null;
  const { count } = await sb.from('agendamentos').select('id', { count: 'exact', head: true })
    .eq('cliente_id', cliente.id).eq('status', 'concluido');
  const meta = Number(cfg.meta) || 10;
  const selos = Math.max(0, (count || 0) - (Number(cliente.fidel_usados) || 0));
  return { selos, meta, premio: cfg.premio, completo: selos >= meta, faltam: Math.max(0, meta - selos), resgates: Number(cliente.fidel_resgates) || 0 };
}

export function cartaoHTML(f) {
  if (!f) return '';
  const pontos = Array.from({ length: f.meta }, (_, i) => `<span class="selo ${i < f.selos ? 'cheio' : ''}">${i < f.selos ? '✓' : i + 1}</span>`).join('');
  return `<div class="cartao-fid ${f.completo ? 'completo' : ''}">
    <div class="cf-topo"><b>🎁 Cartão fidelidade</b><span>${Math.min(f.selos, f.meta)}/${f.meta}</span></div>
    <div class="fid-selos">${pontos}</div>
    <small>${f.completo ? `Prêmio liberado: <b>${esc(f.premio)}</b>` : `Faltam ${f.faltam} para ganhar <b>${esc(f.premio)}</b>`}${f.resgates ? ` · já ganhou ${f.resgates}x` : ''}</small></div>`;
}

// Troca os selos pelo prêmio
export async function resgatarPremio(cliente, f) {
  const { error } = await sb.from('clientes').update({
    fidel_usados: (Number(cliente.fidel_usados) || 0) + f.meta, fidel_resgates: (Number(cliente.fidel_resgates) || 0) + 1,
  }).eq('id', cliente.id);
  if (error) throw error;
}

export const MENSAGENS_PADRAO = {
  confirmacao: 'Olá, {cliente}! Seu horário no {negocio} está marcado: {servico} em {data} às {hora}. Podemos confirmar? 😊',
  lembrete: 'Oi, {cliente}! Passando para lembrar do seu horário amanhã ({data}) às {hora} no {negocio}. Te esperamos! Se precisar remarcar, é só avisar.',
  pos: 'Obrigado pela visita, {cliente}! 💚 Esperamos que tenha gostado. Quando quiser voltar, agende por aqui: {link}',
  aniversario: 'Feliz aniversário, {cliente}! 🎉 Todo o time do {negocio} deseja um dia incrível. Tem um mimo esperando por você no seu próximo horário!',
  saudade: 'Oi, {cliente}! Estamos com saudade de você aqui no {negocio}. 😊 Que tal agendar seu próximo horário? {link}',
  fidelidade: 'Oi, {cliente}! Seu cartão fidelidade no {negocio} está com {selos} de {meta} selos. Faltam só {faltam} para você ganhar {premio}! 🎁 Agende: {link}',
  premio: 'Parabéns, {cliente}! 🎉 Você completou o cartão fidelidade do {negocio} e ganhou {premio}. É só agendar e avisar: {link}',
};
export const msgs = () => ({ ...MENSAGENS_PADRAO, ...(S.neg?.mensagens || {}) });

export function htmlSelect(nome, opcoes, valor, { vazio } = {}) {
  return `<select name="${nome}" id="f-${nome}">${vazio ? `<option value="">${esc(vazio)}</option>` : ''}${
    opcoes.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(valor ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
}
export const tela = () => $('#tela');
