// Núcleo compartilhado: conexão com o Supabase e utilidades de interface.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

export const CFG = window.MARCAI_CONFIG || {};
export const configurado = !!CFG.SUPABASE_URL && !CFG.SUPABASE_URL.includes('SEU-PROJETO');
if (!configurado) {
  document.addEventListener('DOMContentLoaded', () => {
    document.body.insertAdjacentHTML('afterbegin',
      '<div class="aviso-config">Configure o arquivo <b>public/js/config.js</b> com a URL e a chave do seu projeto Supabase.</div>');
  });
}
export const sb = createClient(configurado ? CFG.SUPABASE_URL : 'https://exemplo.supabase.co', CFG.SUPABASE_ANON_KEY || 'x');

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const z = (n) => String(n).padStart(2, '0');
export const hojeISO = (d = new Date()) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const horaTxt = (d) => { d = new Date(d); return `${z(d.getHours())}:${z(d.getMinutes())}`; };
export const dataBR = (d) => new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('pt-BR');
export const dataLonga = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
export const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return hojeISO(d); };
export const minutos = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
export const hhmm = (min) => `${z(Math.floor(min / 60))}:${z(min % 60)}`;
export const soNumeros = (t) => String(t || '').replace(/\D/g, '');
export const iniciais = (nome) => String(nome || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
export const dataHora = (iso, hm) => new Date(`${iso}T${hm}:00`);

export function telBR(t) {
  const n = soNumeros(t);
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return t || '';
}
export function linkWhats(tel, msg) {
  let n = soNumeros(tel);
  if (n.length === 10 || n.length === 11) n = '55' + n;
  return `https://wa.me/${n}${msg ? '?text=' + encodeURIComponent(msg) : ''}`;
}

export const SEGMENTOS = {
  salao: { nome: 'Salão de beleza', ic: '💇‍♀️', cliente: 'Cliente', ficha: 'Preferências e observações' },
  barbearia: { nome: 'Barbearia', ic: '💈', cliente: 'Cliente', ficha: 'Preferências do corte' },
  petshop: { nome: 'Pet shop', ic: '🐶', cliente: 'Tutor', ficha: 'Observações' },
  clinica: { nome: 'Clínica / consultório', ic: '🩺', cliente: 'Paciente', ficha: 'Anamnese / histórico' },
  estetica: { nome: 'Estética', ic: '✨', cliente: 'Cliente', ficha: 'Anamnese / ficha' },
  outro: { nome: 'Outro', ic: '📅', cliente: 'Cliente', ficha: 'Observações' },
};
export const STATUS = { agendado: 'Agendado', confirmado: 'Confirmado', concluido: 'Concluído', faltou: 'Faltou', cancelado: 'Cancelado' };
export const FORMAS = { pix: 'Pix', dinheiro: 'Dinheiro', credito: 'Cartão de crédito', debito: 'Cartão de débito', outro: 'Outro' };
export const CORES = ['#0f9d8a', '#2563eb', '#db2777', '#f59e0b', '#7c3aed', '#16a34a', '#ea580c', '#0891b2', '#475569'];

export function toast(msg, tipo = 'ok') {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${tipo}`;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), 3800);
}

export function erroAmigavel(e) {
  const m = String(e?.message || e || '');
  if (m.includes('LIMITE_PLANO')) return m.split('LIMITE_PLANO:')[1].trim();
  if (m.includes('CONFLITO')) return 'Esse profissional já tem um horário nesse período.';
  if (m.includes('row-level security') || m.includes('permission denied')) return 'Sua conta está bloqueada ou sem permissão. Verifique a assinatura.';
  if (m.includes('Failed to fetch')) return 'Sem conexão com a internet.';
  return m.replace(/^.*?: /, '') || 'Algo deu errado.';
}

// Modal: abre um formulário e resolve com os dados (ou null se cancelar)
export function modal(titulo, htmlCorpo, { botao = 'Salvar', largo = false, onOpen, extras = '' } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-fundo';
    wrap.innerHTML = `
      <form class="modal ${largo ? 'largo' : ''}" novalidate>
        <div class="modal-topo"><h3>${esc(titulo)}</h3><button type="button" class="x" aria-label="Fechar">×</button></div>
        <div class="modal-corpo">${htmlCorpo}</div>
        <div class="modal-rodape">${extras}
          <button type="button" class="btn sec cancelar">${botao ? 'Cancelar' : 'Fechar'}</button>
          ${botao ? `<button type="submit" class="btn">${esc(botao)}</button>` : ''}
        </div>
      </form>`;
    document.body.appendChild(wrap);
    const form = $('form', wrap);
    const fechar = (v) => { wrap.remove(); resolve(v); };
    form.fechar = fechar;
    $('.x', wrap).onclick = () => fechar(null);
    $('.cancelar', wrap).onclick = () => fechar(null);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) fechar(null); });
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const dados = {};
      new FormData(form).forEach((v, k) => { dados[k] = dados[k] !== undefined ? [].concat(dados[k], v) : v; });
      fechar(dados);
    };
    onOpen?.(form, fechar);
    if (window.matchMedia('(min-width: 700px)').matches) setTimeout(() => $('input:not([type=hidden]),select,textarea', form)?.focus(), 60);
  });
}
export const confirmar = (msg, botao = 'Sim, confirmar') =>
  modal('Confirmar', `<p>${esc(msg)}</p>`, { botao }).then((r) => r !== null);

// Gera os horários livres de um dia (usado na agenda e na página pública)
// Horários livres "inteligentes": além da grade (ex.: a cada 30 min), testa também
// o minuto exato em que cada atendimento termina, o fim da pausa e os horários que
// encaixam colados antes do próximo atendimento. Assim um serviço de 45 min que
// acaba 10:45 libera 10:45, e não só 11:00.
export function horariosLivres({ horario, dataISO, duracao, ocupados, profissionalId, agora = new Date() }) {
  const dia = new Date(dataISO + 'T12:00:00').getDay();
  if (!(horario.dias || []).includes(dia)) return [];
  const passo = Number(horario.intervalo) || 30;
  const abre = minutos(horario.abre), fecha = minutos(horario.fecha);
  const pIni = horario.pausa_ini && horario.pausa_fim ? minutos(horario.pausa_ini) : null;
  const pFim = pIni !== null ? minutos(horario.pausa_fim) : null;
  const minimo = new Date(agora.getTime() + (Number(horario.antecedencia_horas) || 0) * 3600e3);
  const meus = ocupados.filter((o) => !profissionalId || o.profissional_id === profissionalId)
    .map((o) => ({ ini: new Date(o.inicio), fim: new Date(o.fim) }));
  const doDia = (d) => d.getHours() * 60 + d.getMinutes();
  const mesmoDia = (d) => hojeISO(d) === dataISO;

  const cand = new Set();
  for (let m = abre; m < fecha; m += passo) cand.add(m);
  cand.add(fecha - duracao);
  if (pIni !== null) { cand.add(pFim); cand.add(pIni - duracao); }
  meus.forEach((o) => {
    if (mesmoDia(o.fim)) cand.add(doDia(o.fim));              // logo depois que termina
    if (mesmoDia(o.ini)) cand.add(doDia(o.ini) - duracao);    // colado antes do próximo
  });
  if (mesmoDia(minimo)) cand.add(Math.ceil(doDia(minimo) / 5) * 5); // primeiro horário possível hoje

  const livres = [];
  [...cand].sort((x, y) => x - y).forEach((m) => {
    if (m < abre || m + duracao > fecha) return;
    if (pIni !== null && m < pFim && m + duracao > pIni) return;
    const ini = dataHora(dataISO, hhmm(m));
    if (ini < minimo) return;
    const fim = new Date(ini.getTime() + duracao * 60e3);
    if (meus.some((o) => o.ini < fim && o.fim > ini)) return;
    livres.push(hhmm(m));
  });
  return livres;
}

export const ICONES = {
  inicio: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  agenda: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  clientes: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/>',
  servicos: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  profissionais: '<circle cx="12" cy="7" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/>',
  financeiro: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  whatsapp: '<path d="M21 12a9 9 0 0 1-13.4 7.9L3 21l1.2-4.4A9 9 0 1 1 21 12z"/><path d="M8.5 9.5c.5 2.5 3.5 5.5 6 6l1.5-1.5-2-1-1 1c-1-.5-2.5-2-3-3l1-1-1-2z"/>',
  assinatura: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  config: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  mais: '<circle cx="12" cy="12" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
};
export const svg = (nome, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[nome] || ''}</svg>`;
export const LOGO = `<span class="marca"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span>marca<b>í</b></span>`;

// Pixel do Meta (só carrega se META_PIXEL estiver no config.js)
export function pixel(evento, dados) {
  const id = CFG.META_PIXEL;
  if (!id) return;
  if (!window.fbq) {
    const f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
    window._fbq = f; f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
    const s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(s);
    fbq('init', id); fbq('track', 'PageView');
  }
  if (evento) fbq('track', evento, dados || {});
}

// Registro do app instalável
export function registrarPWA() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
