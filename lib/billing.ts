/**
 * Envio da OS pronta para o faturamento (NF-e de peças / NFS-e de serviço).
 * O envio passa pela função de servidor /api/faturamento (que guarda o segredo); aqui ficam a
 * conferência do XML antes de enviar, a chamada e o registro do envio na OS.
 */
import { supabase } from './supabase';
import { orderBreakdown, round2 } from './money';
import type { BillingSubmission, Client, Part, ServiceOrder } from '../types';

/** CNPJ da filial SP: o faturamento só aceita NF-e emitida por ele. */
export const BILLING_EMITTER_CNPJ = '05502390000383';
export const MAX_XML_FILE_BYTES = 2_400_000; // em base64 vira ~3,2 MB: abaixo do limite da hospedagem

export const TIPO_LABEL = { nfe_pecas: 'NF-e de peças', nfse_servico: 'NFS-e de serviço', orcamento: 'Orçamento' } as const;
export type BillingTipo = keyof typeof TIPO_LABEL;

// ---------- Conferência do XML (antes de enviar) ----------
export interface NfeInspection {
  key?: string;
  number?: string;
  issuedOn?: string;
  emitter?: string;
  emitterCnpj?: string;
  total?: number;
  itemCount: number;
  /** Problemas que o faturamento recusaria; vazio = pode enviar. */
  problems: string[];
}

const textOf = (root: ParentNode | null | undefined, tag: string): string =>
  (root as Element | null)?.getElementsByTagNameNS?.('*', tag)?.[0]?.textContent?.trim() ?? '';

export function inspectNfeXml(xml: string): NfeInspection {
  const problems: string[] = [];
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return { itemCount: 0, problems: ['O arquivo não é um XML válido.'] };

  const first = (tag: string) => doc.getElementsByTagNameNS('*', tag)[0];
  const inf = first('infNFe');
  if (!inf) return { itemCount: 0, problems: ['Este XML não é uma NF-e. Use o XML completo (procNFe).'] };

  const id = inf.getAttribute('Id') ?? '';
  const key = /^NFe\d{44}$/.test(id) ? id.slice(3) : textOf(doc, 'chNFe') || undefined;
  const prot = first('protNFe');
  const cStat = textOf(prot, 'cStat');
  if (!prot) problems.push('Falta o protocolo de autorização. Envie o XML completo (procNFe), não só o XML sem protocolo ou o DANFE.');
  else if (cStat !== '100') problems.push(`A NF-e não está autorizada (situação ${cStat || '?'}). Notas canceladas ou denegadas são recusadas.`);

  const emit = first('emit');
  const emitterCnpj = textOf(emit, 'CNPJ').replace(/\D/g, '');
  if (emitterCnpj !== BILLING_EMITTER_CNPJ) {
    problems.push(`O emissor da nota (${emitterCnpj || 'sem CNPJ'}) não é a filial SP (${BILLING_EMITTER_CNPJ}). O faturamento só aceita notas dessa filial.`);
  }

  const total = Number(textOf(first('ICMSTot'), 'vNF').replace(',', '.'));
  const issued = textOf(first('ide'), 'dhEmi') || textOf(first('ide'), 'dEmi');
  return {
    key, number: textOf(first('ide'), 'nNF') || undefined, issuedOn: issued ? issued.slice(0, 10) : undefined,
    emitter: textOf(emit, 'xNome') || undefined, emitterCnpj: emitterCnpj || undefined,
    total: Number.isFinite(total) && total > 0 ? total : undefined,
    itemCount: doc.getElementsByTagNameNS('*', 'det').length, problems,
  };
}

export const fileToBase64 = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(new Error('Não consegui ler o arquivo.'));
    r.readAsDataURL(file);
  });

// ---------- Envio ----------
export interface BillingResult {
  ok: boolean;
  duplicado?: boolean;
  /** Orçamento: o faturamento substituiu o que já estava pendente. */
  atualizado?: boolean;
  tipo?: BillingTipo;
  numero?: string;
  externalId?: string;
  amount?: number;
  error?: string;
}

export type BillingPayload =
  | { orderId: string; tipo: 'orcamento'; orcamento: QuoteForBilling }
  | { orderId: string; tipo: 'nfe_pecas'; xmlBase64: string; observacao?: string }
  | { orderId: string; tipo: 'nfse_servico'; numero: string; dataEmissao: string; cliente: string; valor: number; observacao?: string };

const accessToken = async (): Promise<string> => {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error('Sessão expirada. Entre novamente.');
  return t;
};

const callApi = async (method: 'GET' | 'POST', body?: unknown): Promise<BillingResult> => {
  const token = await accessToken();
  let res: Response;
  try {
    res = await fetch('/api/faturamento', {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false, error: 'Sem conexão com o servidor. Verifique a internet e tente de novo.' };
  }
  const json = await res.json().catch(() => null);
  if (!json || typeof json.ok !== 'boolean') {
    return { ok: false, error: 'A integração com o faturamento ainda não está publicada neste ambiente.' };
  }
  return json as BillingResult;
};

/** Envia uma nota ao faturamento e, se foi aceita (ou já constava), registra na OS. */
export async function sendToBilling(payload: BillingPayload): Promise<BillingResult> {
  const result = await callApi('POST', payload);
  if (!result.ok) return result;
  const { error } = await supabase.rpc('record_billing_submission', {
    p_order_id: payload.orderId, p_tipo: result.tipo ?? payload.tipo, p_external_id: result.externalId,
    p_numero: result.numero ?? null, p_amount: result.amount ?? null, p_duplicate: !!result.duplicado,
  });
  // A nota JÁ está no faturamento: se só o registro falhou, avisa sem mandar reenviar.
  if (error) return { ...result, error: `Enviada ao faturamento, mas não consegui registrar na OS: ${error.message}` };
  return result;
}

/** Teste de conexão (só administrador): não cria nada no faturamento. */
export const testBillingConnection = () => callApi('GET');

// ---------- Registro por OS ----------
export const submissionFromRow = (r: any): BillingSubmission => ({
  id: r.id, orderId: r.order_id, tipo: r.tipo, externalId: r.external_id, numero: r.numero ?? undefined,
  amount: r.amount == null ? undefined : Number(r.amount), duplicate: !!r.duplicate, revisions: r.revisions ?? undefined,
  sentByName: r.sent_by_name ?? undefined, sentAt: r.sent_at,
});

export const fetchBillingSubmissions = async (orderId: string): Promise<BillingSubmission[]> => {
  const { data, error } = await supabase.from('billing_submissions').select('*').eq('order_id', orderId).order('sent_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(submissionFromRow);
};

/** A nota (NF-e/NFS-e) só vai ao faturamento quando a OS está pronta (ou já entregue). */
export const canBill = (status: string) => status === 'Pronto' || status === 'Entregue';

/** O orçamento só vai ao faturamento depois que o cliente aprovou. Garantia não é faturada. */
export const canSendQuote = (o: Pick<ServiceOrder, 'status' | 'approvedAt' | 'serviceType'>) =>
  o.serviceType !== 'Warranty' &&
  (['Aguardando Manutenção', 'Em Reparo', 'Pronto', 'Entregue'].includes(o.status) || (o.status === 'Aguardando Peça' && !!o.approvedAt));

// ---------- Orçamento aprovado ----------
export interface QuoteForBilling {
  data_aprovacao: string;
  cliente: { nome: string; documento?: string; telefone?: string; email?: string };
  equipamento: { modelo: string; numero_serie?: string };
  pecas: { codigo?: string; descricao: string; ncm?: string; quantidade: number; valor_unitario: number }[];
  desconto_pecas_percentual: number;
  mao_de_obra?: { descricao?: string; valor: number };
  frete?: { metodo?: string; valor: number };
  total: number;
  observacao?: string;
  /** PDF do orçamento (obrigatório no envio): o faturista emite a NF a partir dele. */
  arquivo_nome?: string;
  arquivo_base64?: string;
}

const digits = (s?: string) => (s ?? '').replace(/\D/g, '');
const clean = (s?: string) => (s ?? '').trim() || undefined;

/** Monta o orçamento no formato do faturamento a partir da OS (mesmas contas da tela de Orçamentos). */
export function buildQuoteForBilling(order: ServiceOrder, client: Client | undefined, parts: Part[], today = new Date().toISOString().slice(0, 10)): QuoteForBilling {
  const b = orderBreakdown(order);
  const partById = new Map(parts.map((p) => [p.id, p]));
  const pecas = (order.items ?? []).map((it) => {
    const p = partById.get(it.partId);
    return {
      ...(clean(p?.code) ? { codigo: clean(p?.code) } : {}),
      descricao: clean(p?.name) ?? 'Item diverso',
      ...(digits(p?.ncm).length === 8 ? { ncm: digits(p?.ncm) } : {}),
      quantidade: it.quantity,
      valor_unitario: round2(it.unitPrice),
    };
  });
  const doc = digits(client?.document);
  const obs = clean(order.technicalReport)?.slice(0, 1000);
  return {
    data_aprovacao: (order.approvedAt ?? '').slice(0, 10) || today,
    cliente: {
      nome: clean(client?.name) ?? 'Cliente não identificado',
      ...(doc ? { documento: doc } : {}),
      ...(digits(client?.phone) ? { telefone: digits(client?.phone) } : {}),
      ...(clean(client?.email) ? { email: clean(client?.email) } : {}),
    },
    equipamento: { modelo: order.model, ...(clean(order.serialNumber) ? { numero_serie: clean(order.serialNumber) } : {}) },
    pecas,
    desconto_pecas_percentual: order.discount || 0,
    ...(b.labor > 0 ? { mao_de_obra: { ...(clean(order.laborDescription) ? { descricao: clean(order.laborDescription) } : {}), valor: b.labor } } : {}),
    ...(b.shipping > 0 || clean(order.shippingMethod) ? { frete: { ...(clean(order.shippingMethod) ? { metodo: clean(order.shippingMethod) } : {}), valor: b.shipping } } : {}),
    total: b.total,
    ...(obs ? { observacao: obs } : {}),
  };
}
