import React from 'react';
import { cn } from '../../lib/cn';
import { OrderStatus } from '../../types';

export type Tone = 'neutral' | 'brand' | 'info' | 'warning' | 'danger' | 'success';

const tones: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-ink-2 ring-line-strong',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-500/30',
  info: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/30',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
  danger: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/30',
  success: 'bg-green-50 text-green-700 ring-green-200 dark:bg-green-500/15 dark:text-green-300 dark:ring-green-500/30',
};

export const Badge = ({
  tone = 'neutral',
  dot,
  className,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
      tones[tone],
      className,
    )}
  >
    {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
    {children}
  </span>
);

/** Fonte única de cor por estado da OS (substitui os mapas espalhados pelas telas). */
export const orderStatusTone: Record<OrderStatus, Tone> = {
  [OrderStatus.PENDING]: 'neutral',
  [OrderStatus.DIAGNOSING]: 'info',
  [OrderStatus.WAITING_APPROVAL]: 'warning',
  [OrderStatus.WAITING_PARTS]: 'warning',
  [OrderStatus.WAITING_MAINTENANCE]: 'info',
  [OrderStatus.IN_REPAIR]: 'brand',
  [OrderStatus.COMPLETED]: 'success',
  [OrderStatus.RETURN]: 'danger',
  [OrderStatus.DELIVERED]: 'neutral',
};

export const StatusBadge = ({ status }: { status: OrderStatus | string }) => (
  <Badge tone={orderStatusTone[status as OrderStatus] ?? 'neutral'} dot>
    {status}
  </Badge>
);

/** Estados da Ordem de Compra. */
export const purchaseStatusTone: Record<string, Tone> = {
  Pendente: 'warning',
  Pago: 'brand',
  Entregue: 'success',
  Cancelado: 'danger',
};
