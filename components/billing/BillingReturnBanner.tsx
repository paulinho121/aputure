import React from 'react';
import { Link } from 'react-router-dom';
import { Undo2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { cn } from '../../lib/cn';

/** Selo vermelho para as listas: o faturista devolveu o orçamento desta OS para correção. */
export const BillingReturnBadge = ({ orderId, className }: { orderId: string; className?: string }) => {
  const { billingReturns } = useApp();
  const r = billingReturns[orderId];
  if (!r) return null;
  return (
    <span
      title={`Devolvido pelo faturamento: ${r.reason}`}
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/30', className)}
    >
      <Undo2 size={12} aria-hidden /> Devolvido p/ correção
    </span>
  );
};

/**
 * Faixa com o motivo da devolução, dentro da OS. Fica até o orçamento corrigido ser reenviado ao faturamento.
 * `link` leva ao orçamento (para telas que não são a de Orçamentos).
 */
export const BillingReturnBanner = ({ orderId, link, className }: { orderId: string; link?: boolean; className?: string }) => {
  const { billingReturns } = useApp();
  const r = billingReturns[orderId];
  if (!r) return null;
  return (
    <div role="alert" className={cn('flex flex-wrap items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm dark:border-red-500/30 dark:bg-red-500/10', className)}>
      <Undo2 size={18} className="mt-0.5 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
      <div className="min-w-0 flex-1 text-red-900 dark:text-red-200">
        <p className="font-semibold">Orçamento devolvido pelo faturamento: corrija e reenvie</p>
        <p className="mt-0.5 break-words">Motivo: {r.reason}</p>
      </div>
      {link && <Link to={`/quotes?orderId=${encodeURIComponent(orderId)}`} className="shrink-0 text-sm font-semibold text-red-800 underline underline-offset-2 dark:text-red-200">Abrir orçamento</Link>}
    </div>
  );
};
