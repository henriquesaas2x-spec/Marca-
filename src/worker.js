// =====================================================================
// MARCAÍ — servidor (Cloudflare Worker)
//   /api/assinar          -> cria a assinatura no Asaas e devolve o link de pagamento
//   /api/asaas/webhook    -> o Asaas avisa quando um pagamento entra (libera a conta)
//   /api/whatsapp/teste   -> envia uma mensagem de teste pelo WhatsApp oficial
//   a cada hora (cron)    -> envia lembretes de WhatsApp
//   todo dia às 03h       -> rotina: bloqueia contas vencidas e apaga as bloqueadas há 30 dias
//   todo o resto          -> arquivos do app (pasta public)
//
// Variáveis (Cloudflare > Worker > Settings > Variables and Secrets):
//   SUPABASE_URL, SUPABASE_SERVICE_KEY (secret), ASAAS_API_KEY (secret),
//   ASAAS_WEBHOOK_TOKEN (secret), ASAAS_AMBIENTE ("producao" ou "sandbox")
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

// ---------------------------------------------------------------- Asaas
function asaasBase(env) {
  return (env.ASAAS_AMBIENTE || 'producao') === 'sandbox' ? 'https://api-sandbox.asaas.com/v3' : 'https://api.asaas.com/v3';
}
async function asaas(env, caminho, metodo = 'GET', corpo) {
  const r = await fetch(asaasBase(env) + caminho, {
    method: metodo,
    headers: { access_token: env.ASAAS_API_KEY, 'Content-Type': 'application/json', 'User-Agent': 'Marcai' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = dados?.errors?.map((e) => e.description).join(' ') || `Asaas ${r.status}`;
    throw new Error(msg);
  }
  return dados;
}

async function assinar(request, env) {
  const user = await usuario(env, request);
  if (!user) return json({ erro: 'Faça login novamente.' }, 401);
  const neg = await negocioDoUsuario(env, user);
  if (!neg) return json({ erro: 'Negócio não encontrado.' }, 404);

  const corpo = await request.json().catch(() => ({}));
  const plano = corpo.plano === 'profissional' ? 'profissional' : 'essencial';
  const ciclo = corpo.ciclo === 'anual' ? 'anual' : 'mensal';
  const forma = ['PIX', 'BOLETO', 'CREDIT_CARD'].includes(corpo.forma) ? corpo.forma : 'UNDEFINED';
  const doc = String(corpo.cpfCnpj || neg.cpf_cnpj || '').replace(/\D/g, '');
  if (doc.length !== 11 && doc.length !== 14) return json({ erro: 'Informe um CPF ou CNPJ válido.' }, 400);

  if (plano === 'essencial') {
    const ativos = await sbRest(env, `profissionais?negocio_id=eq.${neg.id}&ativo=eq.true&select=id`);
    if (ativos.length > 3) return json({ erro: 'Você tem mais de 3 profissionais ativos. Desative alguns ou escolha o plano Profissional.' }, 400);
  }

  try {
    // 1. cliente no Asaas
    let clienteId = neg.asaas_cliente;
    if (!clienteId) {
      const cli = await asaas(env, '/customers', 'POST', {
        name: neg.nome,
        cpfCnpj: doc,
        email: neg.email || user.email,
        mobilePhone: (neg.telefone || '').replace(/\D/g, '') || undefined,
        externalReference: neg.id,
        notificationDisabled: false,
      });
      clienteId = cli.id;
    } else {
      await asaas(env, `/customers/${clienteId}`, 'PUT', { cpfCnpj: doc }).catch(() => {});
    }

    // 2. se já existe assinatura com outro plano/ciclo, encerra para criar a nova
    let assinatura = neg.asaas_assinatura;
    if (assinatura && (neg.plano !== plano || neg.ciclo !== ciclo)) {
      await asaas(env, `/subscriptions/${assinatura}`, 'DELETE').catch(() => {});
      assinatura = null;
    }

    // 3. cria a assinatura (a primeira cobrança vence hoje)
    if (!assinatura) {
      const sub = await asaas(env, '/subscriptions', 'POST', {
        customer: clienteId,
        billingType: forma,
        value: PRECOS[plano][ciclo],
        nextDueDate: hojeSP(),
        cycle: ciclo === 'anual' ? 'YEARLY' : 'MONTHLY',
        description: `Marcaí — plano ${NOMES[plano]} (${ciclo})`,
        externalReference: neg.id,
      });
      assinatura = sub.id;
    }

    await sbRest(env, `negocios?id=eq.${neg.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ asaas_cliente: clienteId, asaas_assinatura: assinatura, plano, ciclo, cpf_cnpj: doc }),
    });

    // 4. link da cobrança em aberto
    const pagamentos = await asaas(env, `/subscriptions/${assinatura}/payments?status=PENDING&limit=1`);
    let p = pagamentos?.data?.[0];
    if (!p) {
      const todos = await asaas(env, `/subscriptions/${assinatura}/payments?limit=1`);
      p = todos?.data?.[0];
    }
    if (p) {
      await sbRest(env, 'faturas?on_conflict=asaas_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ negocio_id: neg.id, asaas_id: p.id, valor: p.value, vencimento: p.dueDate, status: p.status, link: p.invoiceUrl }),
      });
    }
    return json({ ok: true, url: p?.invoiceUrl || null });
  } catch (e) {
    return json({ erro: 'Não foi possível gerar a cobrança: ' + e.message }, 502);
  }
}

async function webhookAsaas(request, env) {
  if (!env.ASAAS_WEBHOOK_TOKEN || request.headers.get('asaas-access-token') !== env.ASAAS_WEBHOOK_TOKEN) {
    return json({ erro: 'não autorizado' }, 401);
  }
  const ev = await request.json().catch(() => null);
  if (!ev) return json({ ok: true });
  const pg = ev.payment;
  try {
    if (pg && ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'].includes(ev.event) && pg.subscription) {
      await sbRpc(env, 'registrar_pagamento', {
        p_assinatura: pg.subscription, p_asaas_id: pg.id, p_valor: pg.value, p_vencimento: pg.dueDate, p_link: pg.invoiceUrl || null,
      });
    } else if (pg && pg.subscription && ['PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED'].includes(ev.event)) {
      const neg = (await sbRest(env, `negocios?asaas_assinatura=eq.${pg.subscription}&select=id`))?.[0];
      if (neg) {
        await sbRest(env, 'faturas?on_conflict=asaas_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({ negocio_id: neg.id, asaas_id: pg.id, valor: pg.value, vencimento: pg.dueDate, status: pg.status, link: pg.invoiceUrl }),
        });
      }
    } else if (['SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED'].includes(ev.event) && ev.subscription?.id) {
      await sbRest(env, `negocios?asaas_assinatura=eq.${ev.subscription.id}&status=in.(ativo,atrasado)`, {
        method: 'PATCH', body: JSON.stringify({ status: 'cancelado' }),
      });
    }
  } catch (e) {
    console.log('webhook erro', e.message);
    return json({ erro: e.message }, 500); // o Asaas tenta de novo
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
      if (p === '/api/asaas/webhook') {
        if (request.method === 'POST') return await webhookAsaas(request, env);
        return json({ ok: true, info: 'Webhook do Marcaí ativo' });
      }
      if (p === '/api/whatsapp/teste' && request.method === 'POST') return await testeWhatsapp(request, env);
      if (p === '/api/status') return json({ ok: true, ambiente: env.ASAAS_AMBIENTE || 'producao', supabase: !!env.SUPABASE_URL });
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
