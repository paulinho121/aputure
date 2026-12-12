import { describe, expect, it } from 'vitest';
import { OrderStatus } from '../types';
import { flowStep, MAIN_FLOW, nextAction, nextStep } from '../lib/orderFlow';

describe('caminho da OS', () => {
  it('cada situação aponta para o passo seguinte, e a entrega vem depois de Pronto ou Devolução', () => {
    expect(nextStep(OrderStatus.PENDING)?.to).toBe(OrderStatus.DIAGNOSING);
    expect(nextStep(OrderStatus.DIAGNOSING)?.to).toBe(OrderStatus.WAITING_APPROVAL);
    expect(nextStep(OrderStatus.WAITING_APPROVAL)?.to).toBe(OrderStatus.WAITING_MAINTENANCE);
    expect(nextStep(OrderStatus.WAITING_PARTS)?.to).toBe(OrderStatus.WAITING_MAINTENANCE);
    expect(nextStep(OrderStatus.WAITING_MAINTENANCE)?.to).toBe(OrderStatus.IN_REPAIR);
    expect(nextStep(OrderStatus.IN_REPAIR)?.to).toBe(OrderStatus.COMPLETED);
    expect(nextStep(OrderStatus.COMPLETED)).toEqual({ label: 'Entregar ao cliente', to: OrderStatus.DELIVERED });
    expect(nextStep(OrderStatus.RETURN)?.to).toBe(OrderStatus.DELIVERED);
  });

  it('OS entregue não tem próximo passo', () => {
    expect(nextStep(OrderStatus.DELIVERED)).toBeNull();
  });

  it('a bancada nunca entrega (entrega pede nota, pagamento e assinatura na tela da OS)', () => {
    for (const s of Object.values(OrderStatus)) expect(nextAction(s)?.to).not.toBe(OrderStatus.DELIVERED);
  });

  it('o passo seguinte nunca leva a uma situação inexistente nem de volta para si mesma', () => {
    for (const s of Object.values(OrderStatus)) {
      const n = nextStep(s);
      if (n) { expect(Object.values(OrderStatus)).toContain(n.to); expect(n.to).not.toBe(s); }
    }
  });

  it('mostra a etapa no caminho principal; desvios ficam na etapa mais próxima', () => {
    expect(flowStep(OrderStatus.PENDING)).toEqual({ step: 1, total: MAIN_FLOW.length });
    expect(flowStep(OrderStatus.DELIVERED).step).toBe(MAIN_FLOW.length);
    expect(flowStep(OrderStatus.WAITING_PARTS).step).toBe(flowStep(OrderStatus.IN_REPAIR).step);
    expect(flowStep(OrderStatus.RETURN).step).toBe(flowStep(OrderStatus.COMPLETED).step);
    for (const s of Object.values(OrderStatus)) expect(flowStep(s).step).toBeGreaterThan(0);
  });
});
