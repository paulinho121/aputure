/**
 * Mensagens prontas ao cliente (WhatsApp / e-mail) por etapa do conserto.
 * O sistema não envia sozinho: monta o texto e abre o canal; o envio fica registrado no histórico.
 */
import { OrderStatus, type Client, type ServiceOrder, type Settings } from '../types';

const firstName = (name?: string) => (name?.trim().split(/\s+/)[0] ?? '').replace(/^\p{L}/u, (c) => c.toUpperCase());

/** Variáveis aceitas nos textos das mensagens (o administrador pode editar os textos em Avisos). */
export const TEMPLATE_VARS = ['nome', 'modelo', 'os', 'link', 'tecnico'] as const;
export const TEMPLATE_VAR_HELP: Record<(typeof TEMPLATE_VARS)[number], string> = {
  nome: 'nome do cliente (empresa: nome completo; pessoa: primeiro nome)',
  modelo: 'equipamento',
  os: 'número da OS',
  link: 'link de acompanhamento/aprovação',
  tecnico: 'assinatura (nome da assistência)',
};
type Vars = Record<(typeof TEMPLATE_VARS)[number], string>;

/** Textos padrão por situação da OS. Quem não editou nada usa estes. */
export const DEFAULT_TEMPLATES: Record<OrderStatus, string> = {
  [OrderStatus.PENDING]:
    'Olá, {nome}! Recebemos o seu {modelo} na MCI Assistência Técnica ({os}). Vamos iniciar a análise e você acompanha cada etapa por aqui: {link}',
  [OrderStatus.DIAGNOSING]:
    'Olá, {nome}! Seu {modelo} ({os}) já está em análise na bancada. Assim que o diagnóstico estiver pronto enviamos o orçamento. Acompanhe: {link}',
  [OrderStatus.WAITING_APPROVAL]:
    'Olá, {nome}! O orçamento do seu {modelo} ({os}) está pronto. Confira os valores e, se estiver de acordo, clique em "Autorizar manutenção" neste link para o equipamento entrar na fila de manutenção: {link}',
  [OrderStatus.WAITING_PARTS]:
    'Olá, {nome}! O reparo do seu {modelo} ({os}) está aguardando a chegada de uma peça. Avisaremos assim que ela chegar. Acompanhe: {link}',
  [OrderStatus.WAITING_MAINTENANCE]:
    'Olá, {nome}! O orçamento do seu {modelo} ({os}) foi aprovado e ele já está na fila de manutenção. Seguimos a ordem de aprovação e avisamos quando o reparo começar. Acompanhe: {link}',
  [OrderStatus.IN_REPAIR]:
    'Olá, {nome}! Seu {modelo} ({os}) já está em reparo. Você pode ver o andamento etapa por etapa aqui: {link}',
  [OrderStatus.COMPLETED]:
    'Olá, {nome}! Seu {modelo} ({os}) está pronto! Todos os testes foram concluídos. Combine conosco a retirada ou o envio. Detalhes: {link}',
  [OrderStatus.RETURN]:
    'Olá, {nome}! Conforme combinado, o seu {modelo} ({os}) será devolvido sem reparo. Qualquer dúvida, estamos à disposição. {link}',
  [OrderStatus.DELIVERED]:
    'Olá, {nome}! Confirmamos a entrega do seu {modelo} ({os}). Obrigado pela confiança! Se notar qualquer coisa, fale com a gente. — {tecnico}',
};

export const renderTemplate = (body: string, vars: Vars): string =>
  body.replace(/\{(nome|modelo|os|link|tecnico)\}/g, (_, k: keyof Vars) => vars[k]);

/** Variáveis escritas no texto que o sistema não conhece (ex.: {cliente}). */
export const unknownVars = (body: string): string[] =>
  [...new Set([...body.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]))].filter((v) => !(TEMPLATE_VARS as readonly string[]).includes(v));

/** Mensagem de erro para um texto inválido (null = ok). Mesmas regras do banco. */
export const validateTemplate = (body: string): string | null => {
  const b = body.trim();
  if (b.length < 10 || b.length > 1000) return 'O texto precisa ter de 10 a 1000 caracteres.';
  const bad = unknownVars(b);
  if (bad.length) return `Variável desconhecida: {${bad[0]}}. Use {nome}, {modelo}, {os}, {link} e {tecnico}.`;
  return null;
};

/** Situações em que o cliente espera ser avisado (alimenta a fila de "Avisos pendentes"). */
export const NOTIFY_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING, OrderStatus.WAITING_APPROVAL, OrderStatus.WAITING_PARTS,
  OrderStatus.WAITING_MAINTENANCE, OrderStatus.COMPLETED, OrderStatus.RETURN,
];

/** O que a pessoa da equipe precisa comunicar em cada situação (rótulo curto da fila). */
export const NOTICE_PURPOSE: Partial<Record<OrderStatus, string>> = {
  [OrderStatus.PENDING]: 'Confirmar o recebimento do equipamento',
  [OrderStatus.WAITING_APPROVAL]: 'Orçamento pronto: pedir a aprovação',
  [OrderStatus.WAITING_PARTS]: 'Avisar que aguarda peça',
  [OrderStatus.WAITING_MAINTENANCE]: 'Orçamento aprovado: entrou na fila',
  [OrderStatus.COMPLETED]: 'Pronto: combinar a retirada ou o envio',
  [OrderStatus.RETURN]: 'Avisar a devolução sem reparo',
};

/** Texto de exemplo para a pré-visualização ao editar. */
export const SAMPLE_VARS: Vars = {
  nome: 'Beatriz', modelo: 'Amaran 100x', os: 'OS-2026-0001', link: 'https://mcitech.vercel.app/#/tracking/OS-2026-0001?token=…', tecnico: 'MCI Assistência Técnica',
};

export interface MessageContext {
  order: ServiceOrder;
  client?: Pick<Client, 'name' | 'phone' | 'email'> & { document?: string };
  settings?: Pick<Settings, 'techName'>;
  trackingUrl: string;
  /** Textos editados pelo administrador (por situação); o que faltar usa o padrão. */
  templates?: Partial<Record<OrderStatus, string>>;
}

export const buildMessage = ({ order, client, settings, trackingUrl, templates }: MessageContext): string =>
  renderTemplate(templates?.[order.status] ?? DEFAULT_TEMPLATES[order.status], {
    // Empresa (CNPJ) é tratada pelo nome completo; pessoa física, pelo primeiro nome.
    nome: (client?.document?.replace(/\D/g, '').length === 14 ? client.name.trim() : firstName(client?.name)) || 'tudo bem',
    modelo: order.model,
    os: order.id,
    link: trackingUrl,
    tecnico: settings?.techName || 'MCI Assistência Técnica',
  });

/** Telefone BR → só dígitos com DDI 55. Devolve null se não parecer um telefone. */
export const normalizePhone = (raw?: string): string | null => {
  let d = (raw ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return /^55\d{10,11}$/.test(d) ? d : null;
};

export const whatsappUrl = (phone: string | undefined, message: string): string | null => {
  const n = normalizePhone(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(message)}` : null;
};

export const mailtoUrl = (email: string | undefined, subject: string, message: string): string | null =>
  email && /\S+@\S+\.\S+/.test(email) ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}` : null;

export const trackingUrlFor = (origin: string, order: Pick<ServiceOrder, 'id' | 'trackingToken'>) =>
  `${origin}/#/tracking/${order.id}?token=${order.trackingToken}`;
