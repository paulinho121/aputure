import { OrderStatus } from '../types';

export interface NextAction { label: string; to: OrderStatus }

/** Próximo passo natural na bancada. Não inclui a entrega (que pede nota, pagamento e assinatura). */
export const nextAction = (s: OrderStatus): NextAction | null => {
  switch (s) {
    case OrderStatus.PENDING: return { label: 'Iniciar análise', to: OrderStatus.DIAGNOSING };
    case OrderStatus.DIAGNOSING: return { label: 'Enviar para aprovação', to: OrderStatus.WAITING_APPROVAL };
    case OrderStatus.WAITING_APPROVAL: return { label: 'Cliente aprovou — entrar na fila', to: OrderStatus.WAITING_MAINTENANCE };
    case OrderStatus.WAITING_MAINTENANCE: return { label: 'Iniciar reparo', to: OrderStatus.IN_REPAIR };
    case OrderStatus.WAITING_PARTS: return { label: 'Peça chegou — voltar para a fila', to: OrderStatus.WAITING_MAINTENANCE };
    case OrderStatus.IN_REPAIR: return { label: 'Marcar como Pronto', to: OrderStatus.COMPLETED };
    default: return null;
  }
};

/** Próximo passo na tela da OS: o da bancada, mais a entrega para quem está pronto ou devolvido. A OS entregue não tem próximo. */
export const nextStep = (s: OrderStatus): NextAction | null => {
  if (s === OrderStatus.COMPLETED || s === OrderStatus.RETURN) return { label: 'Entregar ao cliente', to: OrderStatus.DELIVERED };
  return nextAction(s);
};

/** Caminho principal de uma OS. "Aguardando Peça" e "Devolução" são desvios e ficam na etapa mais próxima. */
export const MAIN_FLOW: OrderStatus[] = [
  OrderStatus.PENDING, OrderStatus.DIAGNOSING, OrderStatus.WAITING_APPROVAL, OrderStatus.WAITING_MAINTENANCE,
  OrderStatus.IN_REPAIR, OrderStatus.COMPLETED, OrderStatus.DELIVERED,
];

export const flowStep = (s: OrderStatus): { step: number; total: number } => {
  const anchor = s === OrderStatus.WAITING_PARTS ? OrderStatus.IN_REPAIR : s === OrderStatus.RETURN ? OrderStatus.COMPLETED : s;
  return { step: MAIN_FLOW.indexOf(anchor) + 1, total: MAIN_FLOW.length };
};
