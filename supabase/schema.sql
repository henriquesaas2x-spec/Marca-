-- =====================================================================
-- MARCAÍ — banco de dados completo
-- Supabase > SQL Editor > New query > cole TUDO > Run.
-- Pode rodar de novo sem perder dados (usa "if not exists" / "or replace").
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. TABELAS
-- ---------------------------------------------------------------------

-- Cada assinante (salão, barbearia, pet shop, clínica...) é um "negócio".
create table if not exists public.negocios (
  id                uuid primary key default gen_random_uuid(),
  dono_id           uuid not null unique references auth.users(id) on delete cascade,
  nome              text not null,
  segmento          text not null default 'salao'
                    check (segmento in ('salao','barbearia','petshop','clinica','estetica','outro')),
  slug              text not null unique,
  telefone          text,
  email             text,
  endereco          text,
  cor               text not null default '#0f9d8a',
  plano             text not null default 'essencial' check (plano in ('essencial','profissional')),
  ciclo             text not null default 'mensal' check (ciclo in ('mensal','anual')),
  status            text not null default 'teste'
                    check (status in ('teste','ativo','atrasado','bloqueado','cancelado')),
  teste_ate         timestamptz not null default (now() + interval '7 days'),
  pago_ate          date,
  bloqueado_em      timestamptz,
  cpf_cnpj          text,
  asaas_cliente     text,
  asaas_assinatura  text,
  horario           jsonb not null default
    '{"dias":[1,2,3,4,5,6],"abre":"09:00","fecha":"19:00","intervalo":30,"antecedencia_horas":1,"agenda_dias":30}',
  mensagens         jsonb not null default '{}',
  agendamento_online boolean not null default true,
  obs_admin         text,
  criado_em         timestamptz not null default now()
);

create table if not exists public.profissionais (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    uuid not null references public.negocios(id) on delete cascade,
  nome          text not null,
  telefone      text,
  cor           text not null default '#0f9d8a',
  comissao_pct  numeric(5,2) not null default 0,
  ativo         boolean not null default true,
  ordem         int not null default 0,
  criado_em     timestamptz not null default now()
);

create table if not exists public.servicos (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    uuid not null references public.negocios(id) on delete cascade,
  nome          text not null,
  duracao_min   int not null default 30 check (duracao_min between 5 and 600),
  preco         numeric(10,2) not null default 0,
  ativo         boolean not null default true,
  online        boolean not null default true,
  criado_em     timestamptz not null default now()
);

create table if not exists public.clientes (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    uuid not null references public.negocios(id) on delete cascade,
  nome          text not null,
  telefone      text,
  email         text,
  nascimento    date,
  ficha         text,            -- anamnese / observações de saúde / preferências
  obs           text,
  criado_em     timestamptz not null default now()
);
create index if not exists clientes_neg_idx on public.clientes(negocio_id);

-- Pets (usado quando o segmento é pet shop)
create table if not exists public.pets (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    uuid not null references public.negocios(id) on delete cascade,
  cliente_id    uuid not null references public.clientes(id) on delete cascade,
  nome          text not null,
  especie       text default 'Cachorro',
  raca          text,
  porte         text,
  obs           text,
  criado_em     timestamptz not null default now()
);

create table if not exists public.agendamentos (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid not null references public.negocios(id) on delete cascade,
  profissional_id uuid references public.profissionais(id) on delete set null,
  servico_id      uuid references public.servicos(id) on delete set null,
  cliente_id      uuid references public.clientes(id) on delete set null,
  pet_id          uuid references public.pets(id) on delete set null,
  inicio          timestamptz not null,
  fim             timestamptz not null,
  preco           numeric(10,2) not null default 0,
  status          text not null default 'agendado'
                  check (status in ('agendado','confirmado','concluido','faltou','cancelado')),
  pago            boolean not null default false,
  forma_pagamento text,
  origem          text not null default 'interno' check (origem in ('interno','online')),
  obs             text,
  lembrete_em     timestamptz,
  criado_em       timestamptz not null default now(),
  check (fim > inicio)
);
create index if not exists ag_neg_inicio_idx on public.agendamentos(negocio_id, inicio);

create table if not exists public.lancamentos (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid not null references public.negocios(id) on delete cascade,
  tipo            text not null check (tipo in ('entrada','saida')),
  descricao       text not null,
  categoria       text,
  valor           numeric(10,2) not null check (valor >= 0),
  data            date not null default current_date,
  pago            boolean not null default true,
  forma           text,
  agendamento_id  uuid unique references public.agendamentos(id) on delete cascade,
  profissional_id uuid references public.profissionais(id) on delete set null,
  criado_em       timestamptz not null default now()
);
create index if not exists lanc_neg_data_idx on public.lancamentos(negocio_id, data);

-- WhatsApp oficial (API da Meta) — cada negócio usa o próprio número
create table if not exists public.whatsapp_config (
  negocio_id      uuid primary key references public.negocios(id) on delete cascade,
  ativo           boolean not null default false,
  phone_number_id text,
  token           text,
  template        text not null default 'lembrete_agendamento',
  idioma          text not null default 'pt_BR',
  horas_antes     int not null default 24 check (horas_antes between 1 and 72),
  ultimo_erro     text,
  atualizado_em   timestamptz not null default now()
);

-- Faturas da assinatura (preenchidas pelo servidor quando o Mercado Pago avisa)
create table if not exists public.faturas (
  id              uuid primary key default gen_random_uuid(),
  negocio_id      uuid references public.negocios(id) on delete cascade,
  asaas_id        text unique,
  valor           numeric(10,2),
  vencimento      date,
  status          text,
  link            text,
  pago_em         timestamptz,
  criado_em       timestamptz not null default now()
);

-- (atualização) ciclo de cobrança para quem instalou uma versão anterior
alter table public.negocios add column if not exists ciclo text not null default 'mensal';

-- Quem é administrador (você, dono do Marcaí)
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- ---------------------------------------------------------------------
-- 2. FUNÇÕES DE ACESSO
-- ---------------------------------------------------------------------

-- Negócio do usuário logado (mesmo bloqueado: para ele conseguir ver e exportar)
create or replace function public.meu_negocio() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.negocios where dono_id = auth.uid()
$$;

-- O acesso está liberado? (teste válido, ativo ou atrasado até 3 dias)
create or replace function public.liberado(n public.negocios) returns boolean
language sql stable as $$
  select case
    when n.status = 'teste' then n.teste_ate > now()
    when n.status in ('ativo','atrasado','cancelado') then coalesce(n.pago_ate, current_date) + 3 >= current_date
    else false end
$$;

-- Negócio do usuário logado, só se estiver liberado (usado para gravar dados)
create or replace function public.meu_negocio_ativo() returns uuid
language sql stable security definer set search_path = public as $$
  select n.id from public.negocios n where n.dono_id = auth.uid() and public.liberado(n)
$$;

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

create or replace function public.limite_profissionais(p_plano text) returns int
language sql immutable as $$ select case when p_plano = 'profissional' then 1000 else 3 end $$;

-- Preços: mensal 39,90 / 59,90 — anual 397 / 597 (equivale a 10 meses: 2 meses grátis)
create or replace function public.preco_plano(p_plano text, p_ciclo text default 'mensal') returns numeric
language sql immutable as $$
  select case
    when p_ciclo = 'anual' then case when p_plano = 'profissional' then 597.00 else 397.00 end
    else case when p_plano = 'profissional' then 59.90 else 39.90 end end
$$;

-- ---------------------------------------------------------------------
-- 3. SEGURANÇA (RLS): cada negócio só enxerga os próprios dados
-- ---------------------------------------------------------------------
alter table public.negocios        enable row level security;
alter table public.profissionais   enable row level security;
alter table public.servicos        enable row level security;
alter table public.clientes        enable row level security;
alter table public.pets            enable row level security;
alter table public.agendamentos    enable row level security;
alter table public.lancamentos     enable row level security;
alter table public.whatsapp_config enable row level security;
alter table public.faturas         enable row level security;
alter table public.admins          enable row level security;

drop policy if exists neg_ler on public.negocios;
create policy neg_ler on public.negocios for select using (dono_id = auth.uid() or public.eh_admin());

do $$
declare t text;
begin
  foreach t in array array['profissionais','servicos','clientes','pets','agendamentos','lancamentos','whatsapp_config'] loop
    execute format('drop policy if exists %1$s_ler on public.%1$s', t);
    execute format('drop policy if exists %1$s_gravar on public.%1$s', t);
    execute format('drop policy if exists %1$s_alterar on public.%1$s', t);
    execute format('drop policy if exists %1$s_apagar on public.%1$s', t);
    execute format('create policy %1$s_ler on public.%1$s for select using (negocio_id = public.meu_negocio())', t);
    execute format('create policy %1$s_gravar on public.%1$s for insert with check (negocio_id = public.meu_negocio_ativo())', t);
    execute format('create policy %1$s_alterar on public.%1$s for update using (negocio_id = public.meu_negocio_ativo()) with check (negocio_id = public.meu_negocio_ativo())', t);
    execute format('create policy %1$s_apagar on public.%1$s for delete using (negocio_id = public.meu_negocio_ativo())', t);
  end loop;
end $$;

drop policy if exists faturas_ler on public.faturas;
create policy faturas_ler on public.faturas for select using (negocio_id = public.meu_negocio() or public.eh_admin());

drop policy if exists admins_ler on public.admins;
create policy admins_ler on public.admins for select using (user_id = auth.uid());

-- Bloqueio de clientes e cartão fidelidade
alter table public.clientes add column if not exists bloqueado boolean not null default false;
alter table public.clientes add column if not exists bloqueio_motivo text;
alter table public.clientes add column if not exists fidel_usados int not null default 0;     -- selos já trocados por prêmio
alter table public.clientes add column if not exists fidel_resgates int not null default 0;   -- quantos prêmios já recebeu
alter table public.negocios add column if not exists logo text;   -- imagem pequena (já reduzida no app)
do $$ begin
  alter table public.negocios add constraint logo_tamanho check (logo is null or (length(logo) < 400000 and logo like 'data:image/%'));
exception when duplicate_object then null; end $$;
alter table public.negocios add column if not exists fidelidade jsonb not null
  default '{"ativo": false, "meta": 10, "premio": "1 atendimento grátis"}'::jsonb;

-- Permissões das tabelas (obrigatório em projetos Supabase novos)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profissionais, public.servicos, public.clientes, public.pets,
  public.agendamentos, public.lancamentos, public.whatsapp_config to authenticated;
grant select on public.negocios, public.faturas, public.admins to authenticated;
grant all on all tables in schema public to service_role;

-- O dono só pode alterar estes campos do próprio negócio (status, plano e datas só pelo sistema)
grant update (nome, telefone, email, endereco, cor, horario, mensagens, agendamento_online, cpf_cnpj, fidelidade, logo)
  on public.negocios to authenticated;
drop policy if exists neg_alterar on public.negocios;
create policy neg_alterar on public.negocios for update using (dono_id = auth.uid()) with check (dono_id = auth.uid());

-- ---------------------------------------------------------------------
-- 4. REGRAS AUTOMÁTICAS
-- ---------------------------------------------------------------------

-- Limite de profissionais por plano
create or replace function public.trg_limite_prof() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_plano text; v_qtd int;
begin
  if new.ativo then
    select plano into v_plano from public.negocios where id = new.negocio_id;
    select count(*) into v_qtd from public.profissionais
      where negocio_id = new.negocio_id and ativo and id <> new.id;
    if v_qtd >= public.limite_profissionais(v_plano) then
      raise exception 'LIMITE_PLANO: o plano Essencial permite até 3 profissionais ativos. Mude para o Profissional para ter ilimitados.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists limite_prof on public.profissionais;
create trigger limite_prof before insert or update of ativo on public.profissionais
  for each row execute function public.trg_limite_prof();

-- Não deixa marcar dois horários ao mesmo tempo para o mesmo profissional
create or replace function public.trg_conflito() returns trigger
language plpgsql as $$
begin
  if new.status in ('agendado','confirmado') and new.profissional_id is not null and exists (
    select 1 from public.agendamentos a
    where a.profissional_id = new.profissional_id and a.id <> new.id
      and a.status in ('agendado','confirmado','concluido')
      and a.inicio < new.fim and a.fim > new.inicio) then
    raise exception 'CONFLITO: este profissional já tem um horário nesse período.';
  end if;
  return new;
end $$;
drop trigger if exists conflito on public.agendamentos;
create trigger conflito before insert or update of inicio, fim, profissional_id, status on public.agendamentos
  for each row execute function public.trg_conflito();

-- Agendamento pago vira entrada no caixa automaticamente (e sai se desmarcar)
create or replace function public.trg_caixa() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_desc text;
begin
  if new.pago and new.status <> 'cancelado' then
    select coalesce(s.nome, 'Atendimento') || coalesce(' — ' || c.nome, '') into v_desc
      from (select 1) x left join public.servicos s on s.id = new.servico_id
      left join public.clientes c on c.id = new.cliente_id;
    insert into public.lancamentos (negocio_id, tipo, descricao, categoria, valor, data, pago, forma, agendamento_id, profissional_id)
    values (new.negocio_id, 'entrada', v_desc, 'Atendimentos', new.preco, (new.inicio at time zone 'America/Sao_Paulo')::date,
            true, new.forma_pagamento, new.id, new.profissional_id)
    on conflict (agendamento_id) do update set valor = excluded.valor, forma = excluded.forma,
      descricao = excluded.descricao, profissional_id = excluded.profissional_id, data = excluded.data;
  else
    delete from public.lancamentos where agendamento_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists caixa on public.agendamentos;
create trigger caixa after insert or update of pago, preco, forma_pagamento, status, profissional_id, servico_id on public.agendamentos
  for each row execute function public.trg_caixa();

-- ---------------------------------------------------------------------
-- 5. CADASTRO DE UM NOVO NEGÓCIO (chamado logo após criar a conta)
-- ---------------------------------------------------------------------
create or replace function public.criar_negocio(p_nome text, p_segmento text, p_telefone text,
  p_plano text, p_dono text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_slug text; v_base text; i int := 0; v_prof uuid;
begin
  if auth.uid() is null then raise exception 'Faça login primeiro'; end if;
  select id into v_id from public.negocios where dono_id = auth.uid();
  if v_id is not null then return v_id; end if;

  v_base := lower(regexp_replace(translate(coalesce(p_nome,'meu-negocio'),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),
    '[^a-zA-Z0-9]+', '-', 'g'));
  v_base := trim(both '-' from left(v_base, 40));
  if v_base = '' then v_base := 'negocio'; end if;
  v_slug := v_base;
  while exists (select 1 from public.negocios where slug = v_slug) loop
    i := i + 1; v_slug := v_base || '-' || i;
  end loop;

  insert into public.negocios (dono_id, nome, segmento, slug, telefone, email, plano)
  values (auth.uid(), p_nome, coalesce(nullif(p_segmento,''),'salao'), v_slug, p_telefone,
          (select email from auth.users where id = auth.uid()),
          case when p_plano = 'profissional' then 'profissional' else 'essencial' end)
  returning id into v_id;

  insert into public.profissionais (negocio_id, nome, telefone, ordem)
  values (v_id, coalesce(nullif(p_dono,''), 'Eu'), p_telefone, 0) returning id into v_prof;

  -- serviços de exemplo por segmento (o dono edita depois)
  insert into public.servicos (negocio_id, nome, duracao_min, preco)
  select v_id, s.nome, s.dur, s.preco from (values
    ('salao','Corte feminino',60,70), ('salao','Escova',45,50), ('salao','Coloração',120,150), ('salao','Manicure',45,35),
    ('barbearia','Corte masculino',30,40), ('barbearia','Barba',30,30), ('barbearia','Corte + barba',60,65), ('barbearia','Sobrancelha',15,15),
    ('petshop','Banho (porte pequeno)',60,50), ('petshop','Banho e tosa',90,90), ('petshop','Tosa higiênica',45,40), ('petshop','Hidratação',30,30),
    ('clinica','Consulta',60,150), ('clinica','Retorno',30,0), ('clinica','Avaliação',45,80),
    ('estetica','Limpeza de pele',60,120), ('estetica','Design de sobrancelha',30,40), ('estetica','Drenagem linfática',60,110),
    ('outro','Atendimento',60,100)
  ) as s(seg, nome, dur, preco) where s.seg = coalesce(nullif(p_segmento,''),'salao');

  return v_id;
end $$;
grant execute on function public.criar_negocio(text,text,text,text,text) to authenticated;

-- Troca de plano pelo próprio cliente (o valor da assinatura é ajustado pelo servidor)
create or replace function public.trocar_plano(p_plano text) returns void
language plpgsql security definer set search_path = public as $$
declare v_neg uuid; v_ativos int;
begin
  select id into v_neg from public.negocios where dono_id = auth.uid();
  if v_neg is null then raise exception 'Negócio não encontrado'; end if;
  if p_plano not in ('essencial','profissional') then raise exception 'Plano inválido'; end if;
  if p_plano = 'essencial' then
    select count(*) into v_ativos from public.profissionais where negocio_id = v_neg and ativo;
    if v_ativos > 3 then raise exception 'LIMITE_PLANO: desative profissionais até ficar com 3 antes de mudar para o Essencial.'; end if;
  end if;
  update public.negocios set plano = p_plano where id = v_neg;
end $$;
grant execute on function public.trocar_plano(text) to authenticated;

-- ---------------------------------------------------------------------
-- 6. AGENDAMENTO ONLINE (página pública, sem login)
-- ---------------------------------------------------------------------
create or replace function public.negocio_publico(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when n.id is null then null
    when not public.liberado(n) or not n.agendamento_online then jsonb_build_object('indisponivel', true, 'nome', n.nome)
    else jsonb_build_object(
      'nome', n.nome, 'segmento', n.segmento, 'cor', n.cor, 'logo', n.logo, 'telefone', n.telefone, 'endereco', n.endereco,
      'horario', n.horario,
      'fidelidade', case when coalesce((n.fidelidade->>'ativo')::boolean, false)
                    then jsonb_build_object('meta', n.fidelidade->'meta', 'premio', n.fidelidade->>'premio') end,
      'servicos', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'duracao', s.duracao_min, 'preco', s.preco) order by s.nome), '[]')
                   from public.servicos s where s.negocio_id = n.id and s.ativo and s.online),
      'profissionais', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome) order by p.ordem, p.nome), '[]')
                   from public.profissionais p where p.negocio_id = n.id and p.ativo))
  end
  from (select 1) x left join public.negocios n on n.slug = p_slug
$$;

create or replace function public.horarios_ocupados(p_slug text, p_dia date) returns table(profissional_id uuid, inicio timestamptz, fim timestamptz)
language sql stable security definer set search_path = public as $$
  select a.profissional_id, a.inicio, a.fim from public.agendamentos a
  join public.negocios n on n.id = a.negocio_id
  where n.slug = p_slug and a.status in ('agendado','confirmado','concluido')
    and a.inicio < ((p_dia + 1)::timestamp at time zone 'America/Sao_Paulo')
    and a.fim > (p_dia::timestamp at time zone 'America/Sao_Paulo')
$$;

create or replace function public.agendar_publico(p_slug text, p_servico uuid, p_profissional uuid, p_inicio timestamptz,
  p_nome text, p_telefone text, p_pet text default null, p_obs text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.negocios; s public.servicos; v_cli uuid; v_pet uuid; v_fim timestamptz; v_id uuid; v_tel text;
  v_bloq boolean; v_selos int; v_fid jsonb;
begin
  select * into n from public.negocios where slug = p_slug;
  if n.id is null or not public.liberado(n) or not n.agendamento_online then raise exception 'Agendamento online indisponível'; end if;
  select * into s from public.servicos where id = p_servico and negocio_id = n.id and ativo and online;
  if s.id is null then raise exception 'Serviço inválido'; end if;
  if not exists (select 1 from public.profissionais where id = p_profissional and negocio_id = n.id and ativo) then
    raise exception 'Profissional inválido'; end if;
  if p_inicio < now() then raise exception 'Escolha um horário futuro'; end if;
  if length(coalesce(trim(p_nome),'')) < 2 then raise exception 'Informe seu nome'; end if;
  v_tel := regexp_replace(coalesce(p_telefone,''), '\D', '', 'g');
  if length(v_tel) < 10 then raise exception 'Informe um WhatsApp válido com DDD'; end if;
  v_fim := p_inicio + make_interval(mins => s.duracao_min);

  select id into v_cli from public.clientes
   where negocio_id = n.id and regexp_replace(coalesce(telefone,''), '\D', '', 'g') = v_tel limit 1;
  select bloqueado into v_bloq from public.clientes where id = v_cli;
  if coalesce(v_bloq, false) then
    raise exception 'BLOQUEADO: Não foi possível agendar pelo link. Fale direto com o estabelecimento, por favor.';
  end if;
  if v_cli is null then
    insert into public.clientes (negocio_id, nome, telefone) values (n.id, trim(p_nome), p_telefone) returning id into v_cli;
  end if;
  if n.segmento = 'petshop' and length(coalesce(trim(p_pet),'')) > 0 then
    select id into v_pet from public.pets where cliente_id = v_cli and lower(nome) = lower(trim(p_pet)) limit 1;
    if v_pet is null then
      insert into public.pets (negocio_id, cliente_id, nome) values (n.id, v_cli, trim(p_pet)) returning id into v_pet;
    end if;
  end if;

  insert into public.agendamentos (negocio_id, profissional_id, servico_id, cliente_id, pet_id, inicio, fim, preco, origem, obs)
  values (n.id, p_profissional, s.id, v_cli, v_pet, p_inicio, v_fim, s.preco, 'online', left(p_obs, 500))
  returning id into v_id;
  v_fid := null;
  if coalesce((n.fidelidade->>'ativo')::boolean, false) then
    select (select count(*) from public.agendamentos where cliente_id = v_cli and status = 'concluido') - fidel_usados
      into v_selos from public.clientes where id = v_cli;
    v_fid := jsonb_build_object('selos', greatest(v_selos, 0), 'meta', coalesce((n.fidelidade->>'meta')::int, 10),
                                'premio', n.fidelidade->>'premio');
  end if;
  return jsonb_build_object('id', v_id, 'telefone_negocio', n.telefone, 'negocio', n.nome, 'fidelidade', v_fid);
end $$;

grant execute on function public.negocio_publico(text) to anon, authenticated;
grant execute on function public.horarios_ocupados(text, date) to anon, authenticated;
grant execute on function public.agendar_publico(text, uuid, uuid, timestamptz, text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. ROTINA DIÁRIA (chamada pelo servidor do Marcaí uma vez por dia)
--    teste vencido -> bloqueia | pagamento atrasado -> atrasado -> bloqueia após 3 dias
--    bloqueado há 30 dias -> apaga a conta e todos os dados
-- ---------------------------------------------------------------------
create or replace function public.rotina_diaria() returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare v_bloq int := 0; v_atr int := 0; v_del int := 0; r record;
begin
  update public.negocios set status = 'atrasado'
   where status = 'ativo' and pago_ate is not null and pago_ate < current_date;
  get diagnostics v_atr = row_count;

  update public.negocios n set status = 'bloqueado', bloqueado_em = now()
   where n.status <> 'bloqueado' and not public.liberado(n);
  get diagnostics v_bloq = row_count;

  for r in select dono_id from public.negocios where status = 'bloqueado' and bloqueado_em < now() - interval '30 days' loop
    delete from auth.users where id = r.dono_id;   -- apaga a conta; os dados saem em cascata
    v_del := v_del + 1;
  end loop;

  return jsonb_build_object('atrasados', v_atr, 'bloqueados', v_bloq, 'apagados', v_del, 'em', now());
end $$;
revoke all on function public.rotina_diaria() from public, anon, authenticated;
grant execute on function public.rotina_diaria() to service_role;

-- Pagamentos pelo Mercado Pago -----------------------------------------
alter table public.negocios add column if not exists pg_assinatura text;  -- id da assinatura automática (preapproval)
alter table public.negocios add column if not exists pg_forma text;       -- 'auto' (cartão recorrente) ou 'avulso' (Pix/boleto/cartão a cada período)
alter table public.faturas add column if not exists pg_id text;           -- id do pagamento no Mercado Pago
alter table public.faturas add column if not exists plano text;
alter table public.faturas add column if not exists ciclo text;
create unique index if not exists faturas_pg_id_key on public.faturas (pg_id);
drop function if exists public.registrar_pagamento(text,text,numeric,date,text);

-- Pagamento aprovado (chamado pelo servidor depois de conferir o pagamento direto na API do Mercado Pago).
-- É idempotente: o mesmo pagamento avisado duas vezes não estende a validade duas vezes.
create or replace function public.registrar_pagamento_mp(p_negocio uuid, p_pg_id text, p_valor numeric,
  p_plano text, p_ciclo text, p_link text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n public.negocios; v_ate date;
begin
  if p_plano not in ('essencial','profissional') or p_ciclo not in ('mensal','anual') then
    raise exception 'PLANO_INVALIDO';
  end if;
  select * into n from public.negocios where id = p_negocio for update;   -- trava: avisos simultâneos entram em fila
  if n.id is null then return jsonb_build_object('ok', false, 'motivo', 'negocio_nao_encontrado'); end if;
  if exists (select 1 from public.faturas where pg_id = p_pg_id and status = 'PAGO') then
    return jsonb_build_object('ok', true, 'repetido', true);
  end if;
  if p_valor < public.preco_plano(p_plano, p_ciclo) - 0.01 then
    raise exception 'VALOR_ABAIXO: % < %', p_valor, public.preco_plano(p_plano, p_ciclo);
  end if;
  -- conta a partir do que for maior: fim do teste grátis, validade atual ou hoje
  v_ate := (greatest(coalesce(n.pago_ate, current_date), current_date,
                     case when n.status = 'teste' then (n.teste_ate at time zone 'America/Sao_Paulo')::date else current_date end)
            + case when p_ciclo = 'anual' then interval '1 year' else interval '1 month' end)::date;
  update public.negocios
     set status = 'ativo', bloqueado_em = null, pago_ate = v_ate, plano = p_plano, ciclo = p_ciclo
   where id = n.id;
  delete from public.faturas where negocio_id = n.id and status = 'PENDENTE';
  insert into public.faturas (negocio_id, pg_id, valor, vencimento, status, link, pago_em, plano, ciclo)
  values (n.id, p_pg_id, p_valor, current_date, 'PAGO', p_link, now(), p_plano, p_ciclo)
  on conflict (pg_id) do update set status = 'PAGO', pago_em = now();
  return jsonb_build_object('ok', true, 'pago_ate', v_ate);
end $$;
revoke all on function public.registrar_pagamento_mp(uuid,text,numeric,text,text,text) from public, anon, authenticated;
grant execute on function public.registrar_pagamento_mp(uuid,text,numeric,text,text,text) to service_role;

-- Lembretes de WhatsApp que precisam sair agora (usado pelo servidor a cada hora)
create or replace function public.lembretes_pendentes() returns table(
  agendamento_id uuid, negocio_id uuid, telefone text, cliente text, servico text, profissional text,
  data_txt text, hora_txt text, negocio text, phone_number_id text, token text, template text, idioma text)
language sql stable security definer set search_path = public as $$
  select a.id, n.id, c.telefone, split_part(c.nome, ' ', 1), coalesce(s.nome, 'Atendimento'), coalesce(p.nome, ''),
         to_char(a.inicio at time zone 'America/Sao_Paulo', 'DD/MM'), to_char(a.inicio at time zone 'America/Sao_Paulo', 'HH24:MI'),
         n.nome, w.phone_number_id, w.token, w.template, w.idioma
  from public.agendamentos a
  join public.negocios n on n.id = a.negocio_id
  join public.whatsapp_config w on w.negocio_id = n.id and w.ativo and w.phone_number_id is not null and w.token is not null
  join public.clientes c on c.id = a.cliente_id and length(regexp_replace(coalesce(c.telefone,''), '\D', '', 'g')) >= 10
  left join public.servicos s on s.id = a.servico_id
  left join public.profissionais p on p.id = a.profissional_id
  where n.plano = 'profissional' and public.liberado(n)
    and a.status in ('agendado','confirmado') and a.lembrete_em is null
    and a.inicio > now() and a.inicio <= now() + make_interval(hours => w.horas_antes)
  limit 500
$$;
revoke all on function public.lembretes_pendentes() from public, anon, authenticated;
grant execute on function public.lembretes_pendentes() to service_role;

-- ---------------------------------------------------------------------
-- 8. PAINEL DO ADMINISTRADOR (só quem está na tabela admins)
-- ---------------------------------------------------------------------
drop function if exists public.admin_listar();
create or replace function public.admin_listar() returns table(
  id uuid, nome text, segmento text, slug text, email text, telefone text, plano text, ciclo text, status text,
  teste_ate timestamptz, pago_ate date, bloqueado_em timestamptz, criado_em timestamptz,
  profissionais bigint, agendamentos_30d bigint, obs_admin text, pg_assinatura text, liberado boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado'; end if;
  return query
  select n.id, n.nome, n.segmento, n.slug, coalesce(n.email, u.email::text), n.telefone, n.plano, n.ciclo, n.status,
         n.teste_ate, n.pago_ate, n.bloqueado_em, n.criado_em,
         (select count(*) from public.profissionais p where p.negocio_id = n.id and p.ativo),
         (select count(*) from public.agendamentos a where a.negocio_id = n.id and a.criado_em > now() - interval '30 days'),
         n.obs_admin, coalesce(n.pg_assinatura, n.pg_forma), public.liberado(n)
  from public.negocios n left join auth.users u on u.id = n.dono_id
  order by n.criado_em desc;
end $$;

create or replace function public.admin_atualizar(p_id uuid, p_plano text, p_status text, p_pago_ate date,
  p_teste_ate timestamptz, p_obs text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado'; end if;
  update public.negocios set plano = coalesce(p_plano, plano), status = coalesce(p_status, status),
    pago_ate = p_pago_ate, teste_ate = coalesce(p_teste_ate, teste_ate), obs_admin = p_obs,
    bloqueado_em = case when coalesce(p_status, status) = 'bloqueado' then coalesce(bloqueado_em, now()) else null end
  where id = p_id;
end $$;

create or replace function public.admin_estender(p_id uuid, p_dias int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado'; end if;
  update public.negocios set
    teste_ate = case when status = 'teste' then greatest(teste_ate, now()) + make_interval(days => p_dias) else teste_ate end,
    pago_ate  = case when status <> 'teste' then greatest(coalesce(pago_ate, current_date), current_date) + p_dias else pago_ate end,
    status    = case when status in ('bloqueado','atrasado','cancelado') then 'ativo' else status end,
    bloqueado_em = null
  where id = p_id;
end $$;

create or replace function public.admin_excluir(p_id uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_dono uuid;
begin
  if not public.eh_admin() then raise exception 'Acesso negado'; end if;
  select dono_id into v_dono from public.negocios where id = p_id;
  delete from auth.users where id = v_dono;
end $$;

grant execute on function public.admin_listar() to authenticated;
grant execute on function public.admin_atualizar(uuid,text,text,date,timestamptz,text) to authenticated;
grant execute on function public.admin_estender(uuid,int) to authenticated;
grant execute on function public.admin_excluir(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 9. TORNAR-SE ADMINISTRADOR (rode depois de criar sua conta no Marcaí,
--    trocando o e-mail pelo seu):
--
--    insert into public.admins (user_id)
--    select id from auth.users where email = 'seu@email.com'
--    on conflict do nothing;
-- ---------------------------------------------------------------------
