/**
 * Ponte segura entre o sistema da assistência e o sistema de faturamento.
 *
 * O faturamento exige um SEGREDO (header x-webhook-secret) e só aceita chamada de servidor para
 * servidor. Por isso o navegador nunca fala com ele direto: fala com esta função, que
 *   1. confere quem está chamando (token do Supabase) e se é da equipe;
 *   2. confere que a OS existe e está pronta/entregue;
 *   3. monta o JSON do faturamento (NF-e de peças ou NFS-e de serviço);
 *   4. envia com o segredo (variáveis do servidor, nunca vão para o navegador).
 *
 * Variáveis na Vercel (Settings > Environment Variables):
 *   FATURAMENTO_AT_URL     https://faturamentomcit.vercel.app/api/assistencia-nota
 *   FATURAMENTO_AT_SECRET  o segredo combinado com o programador do faturamento
 * (a URL e a chave pública do Supabase já existem: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
 *
 * Arquivo sem imports locais de propósito: a Vercel o empacota sozinho, e o `npm run dev:demo`
 * o usa com dependências falsas (ver vite.config.ts).
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

// ---------- Tipos ----------
export interface BillingRequest {
  orderId?: unknown;
  tipo?: unknown;
  /** NF-e de peças: XML procNFe em base64. */
  xmlBase64?: unknown;
  /** NFS-e de serviço. */
  numero?: unknown;
  dataEmissao?: unknown;
  cliente?: unknown;
  valor?: unknown;
  observacao?: unknown;
  /** Orçamento aprovado (peças + serviço). */
  orcamento?: unknown;
}

export interface BillingPlan {
  orderId: string;
  tipo: 'nfe_pecas' | 'nfse_servico' | 'orcamento';
  externalId: string;
  numero?: string;
  amount?: number;
  /** Corpo exato que vai ao faturamento. */
  upstream: Record<string, unknown>;
}

export interface BillingDeps {
  config: { url?: string; secret?: string };
  /** Confere o token e devolve o perfil, ou null se o token não vale. */
  authorize: (token: string) => Promise<{ role: string } | null>;
  /** Situação da OS (null = não existe ou sem acesso). `approved`: o cliente já aprovou o orçamento. */
  orderStatus: (token: string, orderId: string) => Promise<{ status: string; approved: boolean } | null>;
  /** Chamada ao faturamento. */
  forward: (method: 'GET' | 'POST', url: string, secret: string, body?: unknown) => Promise<{ status: number; json: any; vercelId?: string }>;
}

export class BillingInputError extends Error {}

// ---------- Regras puras (testadas) ----------
const MAX_XML_BYTES = 3_200_000; // ~4,3 MB em base64: abaixo do limite de 4,5 MB da hospedagem
const OS_RE = /^[A-Za-z0-9._-]{3,40}$/;
const STAFF = ['admin', 'tecnico', 'atendente'];

const str = (v: unknown, max: number, label: string, required = true): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s && required) throw new BillingInputError(`${label}: campo obrigatório.`);
  if (s.length > max) throw new BillingInputError(`${label}: máximo de ${max} caracteres.`);
  return s;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const money = (v: unknown, label: string): number => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new BillingInputError(`${label}: valor inválido.`);
  return round2(n);
};
const optStr = (v: unknown, max: number, label: string): string | undefined => str(v, max, label, false) || undefined;

/**
 * PDF do orçamento: obrigatório em todo envio (o faturista emite a NF a partir dele). Aceita o prefixo
 * "data:application/pdf;base64,". Devolve o nome (sempre .pdf, sem caminhos) e o base64 limpo.
 */
export const MAX_PDF_BYTES = 3_000_000; // folga abaixo dos 4 MB do faturamento e dos 4,5 MB da hospedagem
export function pdfAttachment(q: Record<string, unknown>, orderId: string): { arquivo_nome: string; arquivo_base64: string } {
  const raw = typeof q.arquivo_base64 === 'string' ? q.arquivo_base64.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '') : '';
  if (!raw) throw new BillingInputError('O PDF do orçamento é obrigatório. Gere o orçamento e tente de novo.');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 !== 0) throw new BillingInputError('O PDF do orçamento está corrompido (base64 inválido).');
  if (!raw.startsWith('JVBER')) throw new BillingInputError('O arquivo do orçamento não é um PDF.'); // "%PDF"
  const bytes = Math.floor((raw.length * 3) / 4) - (raw.endsWith('==') ? 2 : raw.endsWith('=') ? 1 : 0);
  if (bytes > MAX_PDF_BYTES) throw new BillingInputError('O PDF do orçamento passa de 3 MB.');
  const rawName = typeof q.arquivo_nome === 'string' ? q.arquivo_nome.trim() : '';
  const base = (rawName || `orcamento-${orderId}`).replace(/\.pdf$/i, '').replace(/[^\w.\- ()]+/g, '_').slice(0, 100) || `orcamento-${orderId}`;
  return { arquivo_nome: `${base}.pdf`, arquivo_base64: raw };
}

/**
 * Consulta do XML da NF de um orçamento já faturado. O id vem do navegador: só aceita o formato
 * `<OS>-ORC` e devolve a OS correspondente (para conferir que ela existe e a equipe enxerga).
 */
export function consultTarget(raw: unknown): { idExterno: string; orderId: string } {
  const id = typeof raw === 'string' ? raw.trim() : '';
  const m = /^(.+)-ORC$/.exec(id);
  if (!m || !OS_RE.test(m[1])) throw new BillingInputError('Identificador do orçamento inválido.');
  return { idExterno: id, orderId: m[1] };
}

/** Traduz a resposta da consulta do XML. 404 "anexado: false" = ainda sem XML (tentar depois), não é erro. */
const RETURNED = /^devolvid[oa]$/i;
/** Motivo da devolução: aceita os nomes mais prováveis do lado do faturamento. */
const returnReasonOf = (j: any): string =>
  String(j?.motivo ?? j?.motivo_devolucao ?? j?.motivoDevolucao ?? j?.observacao_devolucao ?? j?.mensagem ?? '').trim().slice(0, 500);

export function interpretConsult(status: number, json: any, idExterno: string): { http: number; body: Record<string, unknown> } {
  const msg = typeof json?.error === 'string' ? json.error : '';
  // Devolvido pelo faturista para correção (200 ou 404 "sem XML", o que importa é o status).
  if ((status === 200 || status === 404) && typeof json?.status === 'string' && RETURNED.test(json.status.trim())) {
    return { http: 200, body: { ok: true, found: false, returned: true, returnReason: returnReasonOf(json) || undefined, faturamentoStatus: 'devolvido' } };
  }
  if (status === 200 && json?.ok) {
    const b64 = typeof json.xml_base64 === 'string' ? json.xml_base64.replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '') : '';
    const faturamentoStatus = typeof json.status === 'string' ? json.status.slice(0, 40) : undefined;
    if (!b64) return { http: 200, body: { ok: true, found: false, pending: true, faturamentoStatus } };
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) return { http: 502, body: { ok: false, error: 'O faturamento devolveu um XML corrompido (base64 inválido). Avise o programador de lá.' } };
    const head = Buffer.from(b64.slice(0, 64), 'base64').toString('utf8').replace(/^\uFEFF/, '').trimStart();
    if (!head.startsWith('<')) return { http: 502, body: { ok: false, error: 'O arquivo devolvido pelo faturamento não parece um XML.' } };
    const bytes = Math.floor((b64.length * 3) / 4);
    if (bytes > MAX_XML_BYTES) return { http: 502, body: { ok: false, error: 'O XML devolvido pelo faturamento é grande demais (máximo de ~3 MB).' } };
    const nome = String(json.xml_nome ?? '').replace(/\.xml$/i, '').replace(/[^\w.\- ()]+/g, '_').slice(0, 100) || idExterno;
    const numero = json.nf_numero == null ? undefined : String(json.nf_numero).replace(/\D/g, '').slice(0, 12) || undefined;
    return { http: 200, body: { ok: true, found: true, idExterno, faturamentoStatus, nfNumero: numero, xmlNome: `${nome}.xml`, xmlBase64: b64 } };
  }
  if (status === 404 && json?.anexado === false) return { http: 200, body: { ok: true, found: false, pending: true, faturamentoStatus: typeof json.status === 'string' ? json.status.slice(0, 40) : undefined } };
  if (status === 404) return { http: 422, body: { ok: false, error: msg || 'O faturamento não encontrou este orçamento. Envie o orçamento antes de buscar a NF.' } };
  if (status === 401) return { http: 502, body: { ok: false, error: 'O faturamento não aceitou o segredo da integração. Avise o administrador.' } };
  const detail = msg || (json && typeof json === 'object' && Object.keys(json).length ? JSON.stringify(json) : '');
  return { http: 502, body: { ok: false, error: `O faturamento respondeu ${status}${detail ? ` (“${detail.slice(0, 300)}”)` : ''} ao buscar a NF. Tente novamente em instantes.` } };
}

/** Estados em que o cliente já aprovou o orçamento (a "Aguardando Peça" só conta se houve aprovação). */
export const QUOTE_STATUSES = ['Aguardando Manutenção', 'Em Reparo', 'Pronto', 'Entregue'];
export const orderApprovedForQuote = (o: { status: string; approved: boolean }) =>
  QUOTE_STATUSES.includes(o.status) || (o.status === 'Aguardando Peça' && o.approved);

/** Orçamento aprovado: valida e confere o total antes de enviar (o faturamento recusa se não bater). */
function buildQuotePlan(orderId: string, body: BillingRequest, observacaoTop: string): BillingPlan {
  const q = obj(body.orcamento);
  const cli = obj(q.cliente);
  const eq = obj(q.equipamento);
  const nome = str(cli.nome, 200, 'Cliente');
  const data = str(q.data_aprovacao, 10, 'Data de aprovação');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data + 'T12:00:00Z'))) throw new BillingInputError('Data de aprovação inválida (use AAAA-MM-DD).');

  const rawParts = Array.isArray(q.pecas) ? q.pecas : [];
  if (rawParts.length > 200) throw new BillingInputError('Peças: máximo de 200 itens.');
  const pecas = rawParts.map((p, i) => {
    const it = obj(p);
    const quantidade = Number(it.quantidade);
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 100000) throw new BillingInputError(`Peça ${i + 1}: a quantidade precisa ser maior que zero.`);
    return {
      ...(optStr(it.codigo, 60, `Peça ${i + 1} (código)`) ? { codigo: optStr(it.codigo, 60, `Peça ${i + 1} (código)`) } : {}),
      descricao: str(it.descricao, 200, `Peça ${i + 1} (descrição)`),
      ...(optStr(it.ncm, 8, `Peça ${i + 1} (NCM)`) ? { ncm: optStr(it.ncm, 8, `Peça ${i + 1} (NCM)`) } : {}),
      quantidade,
      valor_unitario: money(it.valor_unitario, `Peça ${i + 1} (valor unitário)`),
    };
  });

  const maoObra = obj(q.mao_de_obra);
  const frete = obj(q.frete);
  const labor = q.mao_de_obra === undefined ? 0 : money(maoObra.valor, 'Mão de obra');
  const ship = q.frete === undefined ? 0 : money(frete.valor, 'Frete');
  const desconto = q.desconto_pecas_percentual === undefined ? 0 : Number(q.desconto_pecas_percentual);
  if (!Number.isFinite(desconto) || desconto < 0 || desconto > 100) throw new BillingInputError('Desconto nas peças: use um percentual entre 0 e 100.');
  if (pecas.length === 0 && labor <= 0) throw new BillingInputError('O orçamento precisa ter peças ou mão de obra.');

  const partsSum = round2(pecas.reduce((a, p) => a + p.valor_unitario * p.quantidade, 0));
  const computed = round2(partsSum - round2(partsSum * (desconto / 100)) + labor + ship);
  const total = money(q.total, 'Total');
  if (Math.abs(total - computed) > 0.01) {
    throw new BillingInputError(`O total (R$ ${total.toFixed(2)}) não bate com a soma dos itens (R$ ${computed.toFixed(2)}). Salve o orçamento e tente de novo.`);
  }

  const externalId = `${orderId}-ORC`;
  const pdf = pdfAttachment(q, orderId);
  const observacao = optStr(q.observacao, 1000, 'Observação') ?? (observacaoTop || undefined);
  return {
    orderId, tipo: 'orcamento', externalId, amount: total,
    upstream: {
      tipo: 'orcamento', id_externo: externalId, numero_os: orderId, data_aprovacao: data, tipo_servico: 'pago',
      cliente: {
        nome,
        ...(optStr(cli.documento, 20, 'Documento') ? { documento: optStr(cli.documento, 20, 'Documento') } : {}),
        ...(optStr(cli.telefone, 30, 'Telefone') ? { telefone: optStr(cli.telefone, 30, 'Telefone') } : {}),
        ...(optStr(cli.email, 200, 'E-mail') ? { email: optStr(cli.email, 200, 'E-mail') } : {}),
      },
      equipamento: {
        modelo: str(eq.modelo, 200, 'Equipamento'),
        ...(optStr(eq.numero_serie, 100, 'Nº de série') ? { numero_serie: optStr(eq.numero_serie, 100, 'Nº de série') } : {}),
      },
      pecas,
      desconto_pecas_percentual: desconto,
      ...(q.mao_de_obra !== undefined ? { mao_de_obra: { ...(optStr(maoObra.descricao, 500, 'Descrição da mão de obra') ? { descricao: optStr(maoObra.descricao, 500, 'Descrição da mão de obra') } : {}), valor: labor } } : {}),
      ...(q.frete !== undefined ? { frete: { ...(optStr(frete.metodo, 100, 'Método de envio') ? { metodo: optStr(frete.metodo, 100, 'Método de envio') } : {}), valor: ship } } : {}),
      total,
      ...(observacao ? { observacao } : {}),
      ...pdf,
    },
  };
}

/** Valida o pedido do navegador e monta o corpo para o faturamento. */
export function buildBillingPlan(body: BillingRequest): BillingPlan {
  const orderId = str(body.orderId, 40, 'OS');
  if (!OS_RE.test(orderId)) throw new BillingInputError('OS inválida.');
  const observacao = str(body.observacao, 1000, 'Observação', false);

  if (body.tipo === 'orcamento') return buildQuotePlan(orderId, body, observacao);

  if (body.tipo === 'nfe_pecas') {
    const b64 = str(body.xmlBase64, 6_000_000, 'XML da NF-e').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new BillingInputError('XML da NF-e: arquivo corrompido (base64 inválido).');
    const bytes = Math.floor((b64.length * 3) / 4);
    if (bytes > MAX_XML_BYTES) throw new BillingInputError('XML da NF-e grande demais para enviar (máximo de ~3 MB).');
    const xml = Buffer.from(b64, 'base64').toString('utf8');
    const chave = /Id="NFe(\d{44})"/.exec(xml)?.[1] ?? /<chNFe>(\d{44})<\/chNFe>/.exec(xml)?.[1];
    if (!chave) throw new BillingInputError('Este XML não é uma NF-e (não achei a chave de acesso). Use o XML completo (procNFe).');
    if (!/<protNFe[\s>]/.test(xml) || !/<cStat>100<\/cStat>/.test(xml)) {
      throw new BillingInputError('A NF-e precisa estar autorizada (XML procNFe com protocolo, cStat 100). Só o DANFE/PDF não serve.');
    }
    const numero = /<nNF>(\d{1,12})<\/nNF>/.exec(xml)?.[1];
    const vNF = Number(/<vNF>([\d.]+)<\/vNF>/.exec(xml)?.[1]);
    const externalId = `${orderId}-NFE-${chave}`;
    return {
      orderId, tipo: 'nfe_pecas', externalId, numero, amount: Number.isFinite(vNF) ? vNF : undefined,
      upstream: { tipo: 'nfe_pecas', id_externo: externalId, xml_base64: b64, ...(observacao ? { observacao } : {}) },
    };
  }

  if (body.tipo === 'nfse_servico') {
    const numero = str(body.numero, 12, 'Número da NFS-e').replace(/\D/g, '');
    if (!numero) throw new BillingInputError('Número da NFS-e: use só dígitos.');
    const data = str(body.dataEmissao, 10, 'Data de emissão');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data + 'T12:00:00Z'))) {
      throw new BillingInputError('Data de emissão inválida (use AAAA-MM-DD).');
    }
    const cliente = str(body.cliente, 200, 'Cliente (tomador)');
    const valor = typeof body.valor === 'number' ? body.valor : Number(String(body.valor ?? '').replace(',', '.'));
    if (!Number.isFinite(valor) || valor < 0) throw new BillingInputError('Valor do serviço inválido.');
    const amount = Math.round(valor * 100) / 100;
    const externalId = `${orderId}-NFSE-${numero}`;
    return {
      orderId, tipo: 'nfse_servico', externalId, numero, amount,
      upstream: { tipo: 'nfse_servico', id_externo: externalId, numero, data_emissao: data, cliente, valor: amount, ...(observacao ? { observacao } : {}) },
    };
  }

  throw new BillingInputError('Tipo de nota inválido.');
}

/** Traduz a resposta do faturamento para algo que a equipe entende (sem expor detalhes internos). */
export function interpretUpstream(status: number, json: any, plan: BillingPlan): { http: number; body: Record<string, unknown> } {
  const msg = typeof json?.error === 'string' ? json.error : '';
  const detail = msg || (json && typeof json === 'object' && Object.keys(json).length ? JSON.stringify(json) : '');
  if (plan.tipo === 'orcamento') {
    const base = { tipo: plan.tipo, externalId: plan.externalId, amount: plan.amount };
    if (status === 201) return { http: 200, body: { ok: true, atualizado: false, ...base } };
    if (status === 200) return { http: 200, body: { ok: true, atualizado: true, ...base } };
    // Orçamento já faturado/cancelado lá: não dá para substituir (diferente da nota, que é só "já constava").
    if (status === 409) return { http: 409, body: { ok: false, error: 'Este orçamento já foi faturado ou cancelado no faturamento e não pode mais ser alterado.' } };
  }
  if (status === 201) return { http: 200, body: { ok: true, duplicado: false, tipo: plan.tipo, numero: plan.numero ?? json?.numero, externalId: plan.externalId, amount: plan.amount } };
  if (status === 409) return { http: 200, body: { ok: true, duplicado: true, tipo: plan.tipo, numero: plan.numero, externalId: plan.externalId, amount: plan.amount } };
  if (status === 400 || status === 404) return { http: 422, body: { ok: false, error: msg || 'O faturamento recusou esta nota. Confira os dados.' } };
  if (status === 401) return { http: 502, body: { ok: false, error: 'O faturamento não aceitou o segredo da integração. Avise o administrador.' } };
  return { http: 502, body: { ok: false, error: `O faturamento respondeu ${status}${detail ? ` (“${detail.slice(0, 300)}”)` : ''} e não aceitou o envio agora. Se repetir, mande esta mensagem ao programador do faturamento.` } };
}

// ---------- Handler ----------
const send = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

const readJson = async (req: IncomingMessage & { body?: unknown }): Promise<any> => {
  if (req.body !== undefined && req.body !== null) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 6_500_000) throw new BillingInputError('Pedido grande demais.');
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
};

export async function handleBilling(req: IncomingMessage & { body?: unknown }, res: ServerResponse, deps: BillingDeps): Promise<void> {
  try {
    const method = req.method ?? 'GET';
    if (method !== 'POST' && method !== 'GET') return send(res, 405, { ok: false, error: 'Método não permitido.' });

    const auth = String(req.headers.authorization ?? '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return send(res, 401, { ok: false, error: 'Entre no sistema para enviar ao faturamento.' });
    const who = await deps.authorize(token);
    if (!who) return send(res, 401, { ok: false, error: 'Sessão expirada. Entre novamente.' });
    if (!STAFF.includes(who.role)) return send(res, 403, { ok: false, error: 'Seu perfil não pode enviar ao faturamento.' });

    // Valores colados na Vercel costumam vir com espaço ou quebra de linha: sem limpar, o envio falha antes de sair daqui.
    const url = deps.config.url?.trim();
    const secret = deps.config.secret?.trim();
    if (!url || !secret) return send(res, 503, { ok: false, error: 'Integração com o faturamento não configurada. Avise o administrador.' });
    if (!/^https:\/\/\S+$/.test(url)) return send(res, 503, { ok: false, error: 'FATURAMENTO_AT_URL precisa começar com https:// e não pode ter espaços. Corrija na Vercel e faça um novo deploy.' });
    if (!/^[\x21-\x7e]+$/.test(secret)) return send(res, 503, { ok: false, error: 'FATURAMENTO_AT_SECRET tem espaço, quebra de linha ou caractere inválido. Cole só o valor, de novo, na Vercel e faça um novo deploy.' });

    // Busca do XML da NF de um orçamento faturado (qualquer perfil da equipe; não cria nada).
    const idParam = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id_externo');
    if (method === 'GET' && idParam !== null) {
      let target: { idExterno: string; orderId: string };
      try { target = consultTarget(idParam); }
      catch (err) { return send(res, 400, { ok: false, error: err instanceof BillingInputError ? err.message : 'Pedido inválido.' }); }
      if (!(await deps.orderStatus(token, target.orderId))) return send(res, 404, { ok: false, error: 'OS não encontrada.' });
      const consultUrl = `${url}${url.includes('?') ? '&' : '?'}id_externo=${encodeURIComponent(target.idExterno)}`;
      let up: { status: number; json: any; vercelId?: string };
      try { up = await deps.forward('GET', consultUrl, secret); }
      catch (err: any) {
        const why = String(err?.cause?.code || err?.name || 'erro');
        console.error('[faturamento] não consegui consultar a NF:', why, 'host:', new URL(url).host);
        return send(res, 502, { ok: false, error: `Não consegui falar com o faturamento (${why}). Tente novamente em instantes.` });
      }
      const out = interpretConsult(up.status, up.json, target.idExterno);
      if (out.http >= 500) console.error('[faturamento] consulta de NF com resposta inesperada:', up.status);
      return send(res, out.http, out.body);
    }

    // Teste de conexão (não cria nada): só o administrador.
    if (method === 'GET') {
      if (who.role !== 'admin') return send(res, 403, { ok: false, error: 'Só o administrador testa a conexão.' });
      const r = await deps.forward('GET', url, secret).catch(() => null);
      if (r?.status === 200 && r.json?.ok) return send(res, 200, { ok: true });
      if (r?.status === 401) return send(res, 200, { ok: false, error: 'O faturamento recusou o segredo (401). Confira FATURAMENTO_AT_SECRET.' });
      if (r?.status === 500) return send(res, 200, { ok: false, error: 'O faturamento respondeu erro de configuração (500). Avise o programador de lá.' });
      return send(res, 200, { ok: false, error: 'Não consegui falar com o faturamento. Confira FATURAMENTO_AT_URL.' });
    }

    let plan: BillingPlan;
    try { plan = buildBillingPlan(await readJson(req)); }
    catch (err) {
      if (err instanceof BillingInputError) return send(res, 400, { ok: false, error: err.message });
      return send(res, 400, { ok: false, error: 'Pedido inválido.' });
    }

    const found = await deps.orderStatus(token, plan.orderId);
    if (found === null) return send(res, 404, { ok: false, error: `OS ${plan.orderId} não encontrada.` });
    if (plan.tipo === 'orcamento') {
      if (!orderApprovedForQuote(found)) return send(res, 409, { ok: false, error: 'Só é possível enviar o orçamento ao faturamento depois que o cliente aprovar.' });
    } else if (found.status !== 'Pronto' && found.status !== 'Entregue') {
      return send(res, 409, { ok: false, error: 'Só é possível enviar ao faturamento uma OS pronta ou entregue.' });
    }

    let up: { status: number; json: any; vercelId?: string };
    try { up = await deps.forward('POST', url, secret, plan.upstream); }
    catch (err: any) {
      // Registra só o tipo da falha (nunca a mensagem inteira: ela pode citar cabeçalhos).
      const why = String(err?.cause?.code || err?.name || 'erro');
      console.error('[faturamento] não consegui chamar o faturamento:', why, 'host:', new URL(url).host);
      return send(res, 502, { ok: false, error: `Não consegui falar com o faturamento (${why}). Tente novamente em instantes; se repetir, avise o administrador.` });
    }

    const out = interpretUpstream(up.status, up.json, plan);
    if (out.http === 502 && up.status !== 401 && up.vercelId && typeof (out.body as any).error === 'string') {
      (out.body as any).error += ` [X-Vercel-Id: ${up.vercelId}]`;
    }
    if (out.http >= 500) console.error('[faturamento] resposta inesperada:', up.status, JSON.stringify(up.json ?? null).slice(0, 200));
    return send(res, out.http, out.body);
  } catch {
    return send(res, 500, { ok: false, error: 'Erro inesperado ao enviar ao faturamento.' });
  }
}

// ---------- Produção (Vercel) ----------
const env = (k: string) => (typeof process !== 'undefined' ? process.env[k] : undefined);

const productionDeps = (): BillingDeps => {
  const base = (env('SUPABASE_URL') || env('VITE_SUPABASE_URL') || '').replace(/\/$/, '');
  const anon = env('SUPABASE_ANON_KEY') || env('VITE_SUPABASE_ANON_KEY') || '';
  const headers = (token: string) => ({ apikey: anon, Authorization: `Bearer ${token}` });
  return {
    config: { url: env('FATURAMENTO_AT_URL'), secret: env('FATURAMENTO_AT_SECRET') },
    authorize: async (token) => {
      if (!base || !anon) return null;
      const u = await fetch(`${base}/auth/v1/user`, { headers: headers(token) });
      if (!u.ok) return null;
      const role = await fetch(`${base}/rest/v1/rpc/my_role`, { method: 'POST', headers: { ...headers(token), 'Content-Type': 'application/json' }, body: '{}' });
      if (!role.ok) return null;
      const r = await role.json();
      return { role: typeof r === 'string' ? r : '' };
    },
    orderStatus: async (token, orderId) => {
      const r = await fetch(`${base}/rest/v1/service_orders?id=eq.${encodeURIComponent(orderId)}&select=status,approved_at`, { headers: headers(token) });
      if (!r.ok) return null;
      const rows = await r.json();
      return Array.isArray(rows) && rows[0] ? { status: String(rows[0].status), approved: !!rows[0].approved_at } : null;
    },
    forward: async (method, url, secret, body) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20_000);
      try {
        const r = await fetch(url, {
          method, signal: ctrl.signal,
          headers: { 'x-webhook-secret': secret, ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
        const json = await r.json().catch(() => ({}));
        return { status: r.status, json, vercelId: r.headers.get('x-vercel-id') ?? undefined };
      } finally { clearTimeout(timer); }
    },
  };
};

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  return handleBilling(req, res, productionDeps());
}
