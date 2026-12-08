// =====================================================================
// MARCAÍ — servidor (Cloudflare Worker)
//   /api/assinar          -> gera o pagamento no Mercado Pago e devolve o link
//   /api/cancelar         -> cancela a renovação automática no cartão
//   /api/mp/webhook       -> o Mercado Pago avisa quando um pagamento entra (libera a conta)
//   /api/whatsapp/teste   -> envia uma mensagem de teste pelo WhatsApp oficial
//   a cada hora (cron)    -> envia lembretes de WhatsApp
//   todo dia às 03h       -> rotina: bloqueia contas vencidas e apaga as bloqueadas há 30 dias
//   todo o resto          -> arquivos do app (pasta public)
//
// Variáveis (Cloudflare > Worker > Settings > Variables and Secrets):
//   SUPABASE_URL, SUPABASE_SERVICE_KEY (secret),
//   MP_ACCESS_TOKEN (secret: Access Token do Mercado Pago; o de teste começa com TEST-),
//   MP_WEBHOOK_SECRET (secret: "assinatura secreta" dos Webhooks no painel do Mercado Pago)
// =====================================================================

const PRECOS = {
  essencial: { mensal: 39.9, anual: 397 },
  profissional: { mensal: 59.9, anual: 597 },
};
const NOMES = { essencial: 'Essencial', profissional: 'Profissional' };
const GRAPH = 'https://graph.facebook.com/v21.0';

const json = (dados, status = 200) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

function hojeSP() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

// ---------------------------------------------------------------- Supabase
function sbHeaders(env, extra = {}) {
  return {
    apikey: env.SUPABASE_SERVICE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}
async function sbRest(env, caminho, opcoes = {}) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${caminho}`, {
    ...opcoes,
    headers: sbHeaders(env, opcoes.headers),
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${texto}`);
  return texto ? JSON.parse(texto) : null;
}
const sbRpc = (env, fn, args = {}) => sbRest(env, `rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });

// Descobre quem está chamando a partir do login do app
async function usuario(env, request) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!r.ok) return null;
  return r.json();
}
async function negocioDoUsuario(env, user) {
  const lista = await sbRest(env, `negocios?dono_id=eq.${user.id}&select=*`);
  return lista?.[0] || null;
}

// ---------------------------------------------------------------- Mercado Pago
// Duas formas de pagar:
//   'auto'   -> assinatura no cartão de crédito (preapproval): renova sozinha todo mês/ano
//   'avulso' -> Checkout Pro (Pix, boleto ou cartão): paga um período por vez; no anual, cartão em até 12x
// Todo aviso (webhook) é conferido buscando o pagamento direto na API do Mercado Pago com o seu token.
const MP = 'https://api.mercadopago.com';

async function mp(env, caminho, metodo = 'GET', corpo, idem) {
  const headers = { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };
  if (idem) headers['X-Idempotency-Key'] = idem;
  const r = await fetch(MP + caminho, { method: metodo, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = dados?.message || dados?.cause?.[0]?.description || `Mercado Pago ${r.status}`;
    throw new Error(msg);
  }
  return dados;
}

const referencia = (negId, plano, ciclo) => `${negId}|${plano}|${ciclo}`;
function lerReferencia(ref) {
  const [negocio, plano, ciclo] = String(ref || '').split('|');
  if (!/^[0-9a-f-]{36}$/i.test(negocio || '') || !PRECOS[plano] || !PRECOS[plano]?.[ciclo]) return null;
  return { negocio, plano, ciclo };
}

async function salvarPendente(env, negId, id, valor, link, plano, ciclo) {
  await sbRest(env, `faturas?negocio_id=eq.${negId}&status=eq.PENDENTE`, { method: 'DELETE' });
  await sbRest(env, 'faturas', {
    method: 'POST',
    body: JSON.stringify({ negocio_id: negId, pg_id: 'link-' + id, valor, vencimento: hojeSP(), status: 'PENDENTE', link, plano, ciclo }),
  });
}

async function assinar(request, env) {
  if (!env.MP_ACCESS_TOKEN) return json({ erro: 'Pagamento ainda não configurado. Fale com o suporte.' }, 503);
  const user = await usuario(env, request);
  if (!user) return json({ erro: 'Faça login novamente.' }, 401);
  const neg = await negocioDoUsuario(env, user);
  if (!neg) return json({ erro: 'Negócio não encontrado.' }, 404);

  const corpo = await request.json().catch(() => ({}));
  const plano = corpo.plano === 'profissional' ? 'profissional' : 'essencial';
  const ciclo = corpo.ciclo === 'anual' ? 'anual' : 'mensal';
  const forma = corpo.forma === 'auto' ? 'auto' : 'avulso';
  const valor = PRECOS[plano][ciclo];
  const origem = new URL(request.url).origin;
  const titulo = `Marcaí — plano ${NOMES[plano]} (${ciclo})`;
  const voltar = `${origem}/app.html#assinatura`;

  if (plano === 'essencial') {
    const ativos = await sbRest(env, `profissionais?negocio_id=eq.${neg.id}&ativo=eq.true&select=id`);
    if (ativos.length > 3) return json({ erro: 'Você tem mais de 3 profissionais ativos. Desative alguns ou escolha o plano Profissional.' }, 400);
  }

  try {
    if (forma === 'avulso') {
      const pref = await mp(env, '/checkout/preferences', 'POST', {
        items: [{ id: `marcai-${plano}-${ciclo}`, title: titulo, quantity: 1, unit_price: valor, currency_id: 'BRL' }],
        payer: { email: user.email },
        external_reference: referencia(neg.id, plano, ciclo),
        metadata: { negocio_id: neg.id, plano, ciclo },
        notification_url: `${origem}/api/mp/webhook?source_news=webhooks`,
        back_urls: { success: voltar, pending: voltar, failure: voltar },
        auto_return: 'approved',
        statement_descriptor: 'MARCAI',
        payment_methods: { installments: ciclo === 'anual' ? 12 : 1 },
      });
      await salvarPendente(env, neg.id, pref.id, valor, pref.init_point, plano, ciclo);
      return json({ ok: true, url: pref.init_point });
    }

    // assinatura automática no cartão
    const emailMP = String(corpo.emailMP || user.email).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailMP)) return json({ erro: 'Informe o e-mail da sua conta Mercado Pago.' }, 400);
    if (neg.pg_assinatura) {
      const atual = await mp(env, `/preapproval/${neg.pg_assinatura}`).catch(() => null);
      const mesmo = atual && atual.external_reference === referencia(neg.id, plano, ciclo);
      if (mesmo && atual.status === 'pending' && atual.init_point) return json({ ok: true, url: atual.init_point });
      if (mesmo && atual.status === 'authorized') return json({ erro: 'Você já tem essa assinatura ativa no cartão. Ela renova sozinha.' }, 400);
      if (atual && ['pending', 'authorized', 'paused'].includes(atual.status)) {
        await mp(env, `/preapproval/${neg.pg_assinatura}`, 'PUT', { status: 'cancelled' }).catch(() => {});
      }
    }
    const sub = await mp(env, '/preapproval', 'POST', {
      reason: titulo,
      external_reference: referencia(neg.id, plano, ciclo),
      payer_email: emailMP,
      auto_recurring: { frequency: ciclo === 'anual' ? 12 : 1, frequency_type: 'months', transaction_amount: valor, currency_id: 'BRL' },
      back_url: voltar,
      status: 'pending',
    });
    await sbRest(env, `negocios?id=eq.${neg.id}`, { method: 'PATCH', body: JSON.stringify({ pg_assinatura: sub.id, pg_forma: 'auto' }) });
    await salvarPendente(env, neg.id, sub.id, valor, sub.init_point, plano, ciclo);
    return json({ ok: true, url: sub.init_point });
  } catch (e) {
    return json({ erro: 'Não foi possível gerar o pagamento: ' + e.message }, 502);
  }
}

// Cancela a renovação automática no cartão (o acesso continua até o fim do período pago)
async function cancelarRenovacao(request, env) {
  const user = await usuario(env, request);
  if (!user) return json({ erro: 'Faça login novamente.' }, 401);
  const neg = await negocioDoUsuario(env, user);
  if (!neg?.pg_assinatura) return json({ erro: 'Você não tem renovação automática ativa.' }, 400);
  try {
    await mp(env, `/preapproval/${neg.pg_assinatura}`, 'PUT', { status: 'cancelled' });
    await sbRest(env, `negocios?id=eq.${neg.id}`, {
      method: 'PATCH', body: JSON.stringify({ pg_forma: null, ...(neg.status === 'ativo' ? { status: 'cancelado' } : {}) }),
    });
    return json({ ok: true });
  } catch (e) {
    return json({ erro: e.message }, 502);
  }
}

// Confere a assinatura x-signature do aviso (quando MP_WEBHOOK_SECRET estiver configurado)
async function assinaturaValida(request, env, dataId) {
  if (!env.MP_WEBHOOK_SECRET) return true;
  const sig = request.headers.get('x-signature') || '';
  const reqId = request.headers.get('x-request-id') || '';
  const partes = Object.fromEntries(sig.split(',').map((p) => p.trim().split('=')).filter((p) => p.length === 2));
  if (!partes.ts || !partes.v1) return false;
  let manifesto = '';
  if (dataId) manifesto += `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};`;
  if (reqId) manifesto += `request-id:${reqId};`;
  manifesto += `ts:${partes.ts};`;
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MP_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(manifesto)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === partes.v1;
}

async function registrar(env, ref, pgId, valor) {
  const r = lerReferencia(ref);
  if (!r) { console.log('pagamento sem referência do Marcaí', pgId, ref); return; }
  await sbRpc(env, 'registrar_pagamento_mp', {
    p_negocio: r.negocio, p_pg_id: String(pgId), p_valor: valor, p_plano: r.plano, p_ciclo: r.ciclo, p_link: null,
  });
}

async function webhookMP(request, env) {
  const url = new URL(request.url);
  const corpo = await request.json().catch(() => ({}));
  const tipo = url.searchParams.get('type') || url.searchParams.get('topic') || corpo.type || corpo.topic || '';
  const id = String(url.searchParams.get('data.id') || url.searchParams.get('id') || corpo?.data?.id || '');
  if (!id) return json({ ok: true });
  if (!(await assinaturaValida(request, env, url.searchParams.get('data.id') || id))) return json({ erro: 'assinatura inválida' }, 401);

  try {
    if (tipo === 'payment') {
      const p = await mp(env, `/v1/payments/${id}`);
      if (p.status !== 'approved') return json({ ok: true });
      let ref = p.external_reference || p.metadata?.external_reference;
      const subId = p.metadata?.preapproval_id || p.point_of_interaction?.transaction_data?.subscription_id;
      if (!lerReferencia(ref) && subId) ref = (await mp(env, `/preapproval/${subId}`)).external_reference;
      await registrar(env, ref, p.id, p.transaction_amount);
    } else if (tipo === 'subscription_authorized_payment') {
      const ap = await mp(env, `/authorized_payments/${id}`);
      if (ap.payment?.status !== 'approved' || !ap.payment?.id) return json({ ok: true });
      const pre = await mp(env, `/preapproval/${ap.preapproval_id}`);
      await registrar(env, pre.external_reference, ap.payment.id, ap.transaction_amount);
    } else if (tipo === 'subscription_preapproval') {
      const pre = await mp(env, `/preapproval/${id}`);
      const r = lerReferencia(pre.external_reference);
      if (!r) return json({ ok: true });
      if (pre.status === 'authorized') {
        await sbRest(env, `negocios?id=eq.${r.negocio}`, { method: 'PATCH', body: JSON.stringify({ pg_assinatura: pre.id, pg_forma: 'auto' }) });
      } else if (pre.status === 'cancelled') {
        await sbRest(env, `negocios?id=eq.${r.negocio}&pg_assinatura=eq.${pre.id}`, { method: 'PATCH', body: JSON.stringify({ pg_forma: null }) });
        await sbRest(env, `negocios?id=eq.${r.negocio}&pg_assinatura=eq.${pre.id}&status=eq.ativo`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelado' }) });
      }
    }
  } catch (e) {
    console.log('webhook MP erro', tipo, id, e.message);
    return json({ erro: e.message }, 500); // o Mercado Pago tenta de novo
  }
  return json({ ok: true });
}

// ---------------------------------------------------------------- WhatsApp oficial
function e164(tel) {
  let n = String(tel || '').replace(/\D/g, '');
  if (n.length === 10 || n.length === 11) n = '55' + n;
  return n;
}
async function enviarTemplate(cfg, para, parametros) {
  const r = await fetch(`${GRAPH}/${cfg.phone_number_id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: e164(para),
      type: 'template',
      template: {
        name: cfg.template,
        language: { code: cfg.idioma || 'pt_BR' },
        components: [{ type: 'body', parameters: parametros.map((t) => ({ type: 'text', text: String(t || '-') })) }],
      },
    }),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados?.error?.message || `WhatsApp ${r.status}`);
  return dados;
}

async function testeWhatsapp(request, env) {
  const user = await usuario(env, request);
  if (!user) return json({ erro: 'Faça login novamente.' }, 401);
  const neg = await negocioDoUsuario(env, user);
  if (!neg) return json({ erro: 'Negócio não encontrado.' }, 404);
  if (neg.plano !== 'profissional') return json({ erro: 'O WhatsApp automático faz parte do plano Profissional.' }, 403);
  const cfg = (await sbRest(env, `whatsapp_config?negocio_id=eq.${neg.id}&select=*`))?.[0];
  if (!cfg?.phone_number_id || !cfg?.token) return json({ erro: 'Preencha o ID do número e o token e salve antes de testar.' }, 400);
  const corpo = await request.json().catch(() => ({}));
  if (e164(corpo.telefone).length < 12) return json({ erro: 'Informe um número com DDD para o teste.' }, 400);
  try {
    await enviarTemplate(cfg, corpo.telefone, ['Cliente Teste', neg.nome, '10/10', '14:00', 'Serviço de teste']);
    await sbRest(env, `whatsapp_config?negocio_id=eq.${neg.id}`, { method: 'PATCH', body: JSON.stringify({ ultimo_erro: null }) });
    return json({ ok: true });
  } catch (e) {
    await sbRest(env, `whatsapp_config?negocio_id=eq.${neg.id}`, { method: 'PATCH', body: JSON.stringify({ ultimo_erro: e.message }) });
    return json({ erro: e.message }, 502);
  }
}

async function enviarLembretes(env) {
  const lista = await sbRpc(env, 'lembretes_pendentes');
  let enviados = 0;
  for (const l of lista || []) {
    try {
      await enviarTemplate(l, l.telefone, [l.cliente, l.negocio, l.data_txt, l.hora_txt, l.servico]);
      await sbRest(env, `agendamentos?id=eq.${l.agendamento_id}`, {
        method: 'PATCH', body: JSON.stringify({ lembrete_em: new Date().toISOString() }),
      });
      enviados++;
    } catch (e) {
      await sbRest(env, `whatsapp_config?negocio_id=eq.${l.negocio_id}`, {
        method: 'PATCH', body: JSON.stringify({ ultimo_erro: `${new Date().toISOString().slice(0, 16)} ${e.message}` }),
      }).catch(() => {});
      // marca mesmo assim para não insistir em um número inválido a cada hora
      await sbRest(env, `agendamentos?id=eq.${l.agendamento_id}`, {
        method: 'PATCH', body: JSON.stringify({ lembrete_em: new Date().toISOString() }),
      }).catch(() => {});
    }
  }
  return enviados;
}

// ---------------------------------------------------------------- entrada
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname.replace(/\/+$/, '');
    try {
      if (p === '/api/assinar' && request.method === 'POST') return await assinar(request, env);
      if (p === '/api/cancelar' && request.method === 'POST') return await cancelarRenovacao(request, env);
      if (p === '/api/mp/webhook') {
        if (request.method === 'POST') return await webhookMP(request, env);
        return json({ ok: true, info: 'Webhook do Marcaí ativo' });
      }
      if (p === '/api/whatsapp/teste' && request.method === 'POST') return await testeWhatsapp(request, env);
      if (p === '/api/status') return json({ ok: true, pagamento: env.MP_ACCESS_TOKEN ? (env.MP_ACCESS_TOKEN.startsWith('TEST-') ? 'mercadopago-teste' : 'mercadopago') : 'nao-configurado', supabase: !!env.SUPABASE_URL });
      if (p.startsWith('/api/')) return json({ erro: 'Rota não encontrada' }, 404);
    } catch (e) {
      return json({ erro: e.message }, 500);
    }
    // link curto de agendamento: /a/nome-do-negocio
    const m = p.match(/^\/a\/([a-z0-9-]+)$/);
    if (m) return Response.redirect(`${url.origin}/agendar.html?n=${m[1]}`, 302);
    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      const enviados = await enviarLembretes(env).catch((e) => console.log('lembretes', e.message));
      console.log('lembretes enviados', enviados);
      // 06:00 UTC = 03:00 em Brasília
      if (new Date(event.scheduledTime).getUTCHours() === 6) {
        const r = await sbRpc(env, 'rotina_diaria').catch((e) => ({ erro: e.message }));
        console.log('rotina diária', JSON.stringify(r));
      }
    })());
  },
};
