/**
 * Mensagens prontas ao cliente (WhatsApp / e-mail) por etapa do conserto.
 * O sistema não envia sozinho: monta o texto e abre o canal; o envio fica registrado no histórico.
 */
import { OrderStatus, type Client, type ServiceOrder, type Settings } from '../types';

export interface MessageContext {
  order: ServiceOrder;
  client?: Pick<Client, 'name' | 'phone' | 'email'> & { document?: string };
  settings?: Pick<Settings, 'techName'>;
  trackingUrl: string;
}

const firstName = (name?: string) => (name?.trim().split(/\s+/)[0] ?? '').replace(/^\p{L}/u, (c) => c.toUpperCase());

type Template = (c: { nome: string; modelo: string; os: string; link: string; tecnico: string }) => string;

const TEMPLATES: Record<OrderStatus, Template> = {
  [OrderStatus.PENDING]: (c) =>
    `Olá, ${c.nome}! Recebemos o seu ${c.modelo} na MCI Assistência Técnica (${c.os}). Vamos iniciar a análise e você acompanha cada etapa por aqui: ${c.link}`,
  [OrderStatus.DIAGNOSING]: (c) =>
    `Olá, ${c.nome}! Seu ${c.modelo} (${c.os}) já está em análise na bancada. Assim que o diagnóstico estiver pronto enviamos o orçamento. Acompanhe: ${c.link}`,
  [OrderStatus.WAITING_APPROVAL]: (c) =>
    `Olá, ${c.nome}! O orçamento do seu ${c.modelo} (${c.os}) está pronto. Confira os valores e, se estiver de acordo, clique em "Autorizar manutenção" neste link para o equipamento entrar na fila de manutenção: ${c.link}`,
  [OrderStatus.WAITING_PARTS]: (c) =>
    `Olá, ${c.nome}! O reparo do seu ${c.modelo} (${c.os}) está aguardando a chegada de uma peça. Avisaremos assim que ela chegar. Acompanhe: ${c.link}`,
  [OrderStatus.WAITING_MAINTENANCE]: (c) =>
    `Olá, ${c.nome}! O orçamento do seu ${c.modelo} (${c.os}) foi aprovado e ele já está na fila de manutenção. Seguimos a ordem de aprovação e avisamos quando o reparo começar. Acompanhe: ${c.link}`,
  [OrderStatus.IN_REPAIR]: (c) =>
    `Olá, ${c.nome}! Seu ${c.modelo} (${c.os}) já está em reparo. Você pode ver o andamento etapa por etapa aqui: ${c.link}`,
  [OrderStatus.COMPLETED]: (c) =>
    `Olá, ${c.nome}! Seu ${c.modelo} (${c.os}) está pronto! Todos os testes foram concluídos. Combine conosco a retirada ou o envio. Detalhes: ${c.link}`,
  [OrderStatus.RETURN]: (c) =>
    `Olá, ${c.nome}! Conforme combinado, o seu ${c.modelo} (${c.os}) será devolvido sem reparo. Qualquer dúvida, estamos à disposição. ${c.link}`,
  [OrderStatus.DELIVERED]: (c) =>
    `Olá, ${c.nome}! Confirmamos a entrega do seu ${c.modelo} (${c.os}). Obrigado pela confiança! Se notar qualquer coisa, fale com a gente. — ${c.tecnico}`,
};

export const buildMessage = ({ order, client, settings, trackingUrl }: MessageContext): string =>
  TEMPLATES[order.status]({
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
