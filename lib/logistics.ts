/**
 * Logística: coleta pedida pelo cliente (cliente → MCI) e envio rastreável (MCI → cliente).
 * Parte pura (rótulos, validação, links de rastreio, mensagens) no topo; acesso ao banco abaixo.
 */
import { supabase } from './supabase';
import { fetchAll } from './fetchAll';
import { normalizePhone } from './notifications';
import type { PickupEvent, PickupRequest, PickupStatus } from '../types';

// ---------- Rótulos e fluxo ----------
export const PICKUP_LABEL: Record<PickupStatus, string> = {
  requested: 'Coleta solicitada',
  scheduled: 'Coleta agendada',
  collected: 'Em trânsito',
  received: 'Recebido na MCI',
  cancelled: 'Cancelada',
};

export const PICKUP_TONE: Record<PickupStatus, 'warning' | 'info' | 'brand' | 'success' | 'neutral'> = {
  requested: 'warning',
  scheduled: 'info',
  collected: 'brand',
  received: 'success',
  cancelled: 'neutral',
};

/** Etapas que o cliente vê na linha do tempo (cancelada fica de fora). */
export const PICKUP_STEPS: PickupStatus[] = ['requested', 'scheduled', 'collected', 'received'];
export const OPEN_PICKUP: PickupStatus[] = ['requested', 'scheduled', 'collected'];

export const pickupStepIndex = (s: PickupStatus): number => PICKUP_STEPS.indexOf(s);
/** O cliente só cancela enquanto o equipamento ainda não saiu. */
export const canCancelPickup = (s: PickupStatus) => s === 'requested' || s === 'scheduled';

// ---------- Transportadoras e links de rastreio ----------
export const CARRIERS = ['Correios', 'Jadlog', 'Azul Cargo', 'Loggi', 'Total Express', 'Transportadora própria', 'Outra'] as const;

export const normalizeCode = (raw?: string) => (raw ?? '').replace(/\s+/g, '').toUpperCase();

/** Código dos Correios: 2 letras + 9 números + 2 letras (ex.: AA123456789BR). */
export const isCorreiosCode = (raw?: string) => /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(normalizeCode(raw));

/** Link para o cliente acompanhar: o que a equipe colou (https) ou, para os Correios, a consulta pelo código. */
export const trackingLink = (p: { carrier?: string; code?: string; url?: string }): string | null => {
  if (p.url && /^https:\/\/\S+$/i.test(p.url.trim())) return p.url.trim();
  const code = normalizeCode(p.code);
  if (code && (/correios|sedex|pac/i.test(p.carrier ?? '') || isCorreiosCode(code))) {
    return `https://www.linkcorreios.com.br/?id=${encodeURIComponent(code)}`;
  }
  return null;
};

// ---------- Endereço ----------
export const onlyDigits = (s: string) => s.replace(/\D/g, '');
export const formatCep = (raw: string) => {
  const d = onlyDigits(raw).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

export const addressLine = (p: Pick<PickupRequest, 'street' | 'number' | 'complement' | 'neighborhood' | 'city' | 'state' | 'zipCode'>) =>
  `${p.street}, ${p.number}${p.complement ? ` - ${p.complement}` : ''} · ${p.neighborhood} · ${p.city}/${p.state} · CEP ${formatCep(p.zipCode)}`;

// ---------- Validação do pedido (mesmas regras do banco, para avisar antes de enviar) ----------
export interface PickupForm {
  registrationId: string;
  brand: string; model: string; serial: string; problem: string;
  name: string; phone: string;
  zip: string; street: string; number: string; complement: string; neighborhood: string; city: string; state: string;
  packages: number; preferred: string; notes: string;
}

export type PickupErrors = Partial<Record<'model' | 'problem' | 'name' | 'phone' | 'zip' | 'street' | 'number' | 'neighborhood' | 'city' | 'state' | 'packages' | 'preferred' | 'notes', string>>;

const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayISO = () => isoDate(new Date());
export const addDaysISO = (days: number, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + days); return isoDate(d); };

export const validatePickup = (f: PickupForm, today = todayISO()): PickupErrors => {
  const e: PickupErrors = {};
  if (f.model.trim().length < 2) e.model = 'Informe o modelo do equipamento.';
  if (f.problem.trim().length < 5) e.problem = 'Descreva o defeito (pelo menos 5 letras).';
  if (f.name.trim().length < 3) e.name = 'Informe o nome de quem vai entregar o equipamento.';
  if (!normalizePhone(f.phone)) e.phone = 'Informe o telefone com DDD.';
  if (onlyDigits(f.zip).length !== 8) e.zip = 'CEP deve ter 8 números.';
  if (f.street.trim().length < 2) e.street = 'Informe a rua.';
  if (!f.number.trim()) e.number = 'Informe o número.';
  if (f.neighborhood.trim().length < 2) e.neighborhood = 'Informe o bairro.';
  if (f.city.trim().length < 2) e.city = 'Informe a cidade.';
  if (!/^[A-Za-z]{2}$/.test(f.state.trim())) e.state = 'Use a sigla do estado (ex.: SP).';
  if (!Number.isInteger(f.packages) || f.packages < 1 || f.packages > 20) e.packages = 'Entre 1 e 20 volumes.';
  if (f.preferred && (f.preferred < today || f.preferred > addDaysISO(60, new Date(today + 'T12:00:00')))) e.preferred = 'Escolha uma data a partir de hoje (até 60 dias).';
  if (f.notes.length > 500) e.notes = 'Máximo de 500 letras.';
  return e;
};

// ---------- Mensagens (a equipe revisa e envia pelo WhatsApp) ----------
const firstName = (n?: string) => (n?.trim().split(/\s+/)[0] ?? '').replace(/^\p{L}/u, (c) => c.toUpperCase()) || 'tudo bem';
const brDate = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

export const pickupMessage = (p: PickupRequest): string => {
  const nome = firstName(p.contactName);
  switch (p.status) {
    case 'scheduled':
      return `Olá, ${nome}! Sua coleta ${p.code} (${p.model}) está agendada para ${brDate(p.scheduledFor)}${p.carrier ? ` com ${p.carrier}` : ''}. Deixe o equipamento bem embalado e com a nota/identificação junto. Qualquer dúvida, é só responder. — MCI Assistência Técnica`;
    case 'collected': {
      const link = trackingLink({ carrier: p.carrier, code: p.trackingCode, url: p.trackingUrl });
      return `Olá, ${nome}! Seu ${p.model} foi coletado (${p.code}) e já está a caminho da MCI${p.trackingCode ? `. Código de rastreio: ${p.trackingCode}` : ''}${link ? ` — acompanhe: ${link}` : ''}. Você também vê tudo em "Minha conta".`;
    }
    case 'received':
      return `Olá, ${nome}! Recebemos o seu ${p.model} (${p.code})${p.orderId ? `. Ele foi registrado na ${p.orderId}` : ''}. Assim que o diagnóstico estiver pronto enviamos o orçamento para você autorizar. — MCI Assistência Técnica`;
    case 'cancelled':
      return `Olá, ${nome}! A coleta ${p.code} foi cancelada${p.cancelReason ? `: ${p.cancelReason}` : ''}. Se precisar, é só pedir uma nova em "Minha conta". — MCI Assistência Técnica`;
    default:
      return `Olá, ${nome}! Recebemos o seu pedido de coleta ${p.code} (${p.model}). Em breve confirmamos a data. — MCI Assistência Técnica`;
  }
};

/** Mensagem do envio da OS ao cliente (código de rastreio + link do acompanhamento). */
export const shipmentMessage = (c: { nome?: string; modelo: string; os: string; carrier?: string; code?: string; eta?: string; trackLink?: string | null; osLink: string }): string => {
  const nome = firstName(c.nome);
  return `Olá, ${nome}! Seu ${c.modelo} (${c.os}) foi enviado${c.carrier ? ` por ${c.carrier}` : ''}.${c.code ? ` Código de rastreio: ${c.code}.` : ''}${c.eta ? ` Previsão de entrega: ${brDate(c.eta)}.` : ''}${c.trackLink ? ` Rastreie a entrega: ${c.trackLink}` : ''}\n\nAcompanhe também pelo seu link: ${c.osLink}`;
};

// ---------- Banco ----------
const must = <T,>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

export const pickupFromRow = (r: any): PickupRequest => ({
  id: r.id,
  code: r.code,
  ownerId: r.owner_id,
  registrationId: r.registration_id ?? undefined,
  brand: r.brand ?? undefined,
  model: r.model,
  serialNumber: r.serial_number ?? undefined,
  problem: r.problem,
  contactName: r.contact_name,
  contactPhone: r.contact_phone,
  zipCode: r.zip_code,
  street: r.street,
  number: r.number,
  complement: r.complement ?? undefined,
  neighborhood: r.neighborhood,
  city: r.city,
  state: r.state,
  packages: r.packages,
  preferredDate: r.preferred_date ?? undefined,
  notes: r.notes ?? undefined,
  status: r.status,
  scheduledFor: r.scheduled_for ?? undefined,
  carrier: r.carrier ?? undefined,
  trackingCode: r.tracking_code ?? undefined,
  trackingUrl: r.tracking_url ?? undefined,
  orderId: r.order_id ?? undefined,
  cancelReason: r.cancel_reason ?? undefined,
  staffNotes: r.staff_notes ?? undefined,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const pickupEventFromRow = (e: any): PickupEvent => ({
  id: e.id, pickupId: e.pickup_id, status: e.status, summary: e.summary, actorName: e.actor_name ?? undefined, createdAt: e.created_at,
});

export const fetchMyPickups = async (userId: string): Promise<PickupRequest[]> =>
  (must(await supabase.from('pickup_requests').select('*').eq('owner_id', userId).order('created_at', { ascending: false })) ?? []).map(pickupFromRow);

/** Fila da equipe: todas as coletas, mais recentes primeiro. */
export const fetchAllPickups = async (): Promise<PickupRequest[]> =>
  (await fetchAll((from, to) => supabase.from('pickup_requests').select('*').order('created_at', { ascending: false }).order('id').range(from, to))).map(pickupFromRow);

export const fetchPickupEvents = async (pickupIds: string[]): Promise<PickupEvent[]> => {
  if (pickupIds.length === 0) return [];
  const rows = must(await supabase.from('pickup_events').select('*').in('pickup_id', pickupIds).order('created_at', { ascending: true })) ?? [];
  return rows.map(pickupEventFromRow);
};

export const requestPickup = async (f: PickupForm): Promise<string> =>
  must(await supabase.rpc('request_pickup', {
    p_registration: f.registrationId || null,
    p_brand: f.brand.trim() || null,
    p_model: f.model.trim(),
    p_serial: f.serial.trim() || null,
    p_problem: f.problem.trim(),
    p_name: f.name.trim(),
    p_phone: f.phone.trim(),
    p_zip: onlyDigits(f.zip),
    p_street: f.street.trim(),
    p_number: f.number.trim(),
    p_complement: f.complement.trim() || null,
    p_neighborhood: f.neighborhood.trim(),
    p_city: f.city.trim(),
    p_state: f.state.trim().toUpperCase(),
    p_packages: f.packages,
    p_preferred: f.preferred || null,
    p_notes: f.notes.trim() || null,
  })) as string;

export const cancelMyPickup = async (id: string, reason?: string) =>
  must(await supabase.rpc('cancel_my_pickup', { p_id: id, p_reason: reason?.trim() || null }));

export interface PickupUpdate {
  status: PickupStatus; carrier?: string; trackingCode?: string; trackingUrl?: string;
  scheduledFor?: string; orderId?: string; message?: string; staffNotes?: string;
}
export const staffUpdatePickup = async (id: string, u: PickupUpdate) =>
  must(await supabase.rpc('staff_update_pickup', {
    p_id: id, p_status: u.status, p_carrier: u.carrier || null, p_tracking_code: u.trackingCode || null,
    p_tracking_url: u.trackingUrl || null, p_scheduled_for: u.scheduledFor || null, p_order_id: u.orderId || null,
    p_message: u.message || null, p_staff_notes: u.staffNotes || null,
  }));

export interface ShipmentInput { carrier: string; code?: string; url?: string; eta?: string }
export const registerShipment = async (orderId: string, s: ShipmentInput | null) =>
  must(await supabase.rpc('register_shipment', {
    p_order_id: orderId, p_carrier: s?.carrier ?? '', p_code: s?.code || null, p_url: s?.url || null, p_eta: s?.eta || null,
  }));
