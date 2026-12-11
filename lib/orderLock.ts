import { OrderStatus } from '../types';

/**
 * OS entregue = processo finalizado: somente leitura (não altera, não exclui, não recebe peças, fotos
 * nem anotações). A trava de verdade está no banco (migration_phase19_lock_delivered.sql); aqui ela
 * só deixa as telas coerentes e evita o clique que o banco recusaria.
 * A única saída é o administrador reabrir a OS (volta para "Pronto"), com motivo.
 */
export const isOrderLocked = (order?: { status?: string } | null): boolean => order?.status === OrderStatus.DELIVERED;

export const LOCKED_MESSAGE = 'Esta OS já foi entregue: somente leitura.';
