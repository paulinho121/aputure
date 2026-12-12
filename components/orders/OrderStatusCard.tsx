import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { OrderStatus } from '../../types';
import type { SlaInfo } from '../../lib/sla';
import { flowStep, MAIN_FLOW } from '../../lib/orderFlow';
import { cn } from '../../lib/cn';
import { StatusBadge } from '../ui';
import { SlaBadge } from '../sla/SlaBadge';

/**
 * Situação da OS: onde ela está no caminho, há quanto tempo, e as outras situações escondidas atrás de um botão
 * (pular etapas é raro; deixar as 9 à vista convidava ao clique errado).
 */
export const OrderStatusCard = ({ status, sla, locked, onChange }: { status: OrderStatus; sla?: SlaInfo; locked: boolean; onChange: (s: OrderStatus) => void }) => {
  const [showAll, setShowAll] = useState(false);
  const { step, total } = flowStep(status);
  return (
    <section aria-label="Situação da OS" className="rounded-xl border border-brand-100 bg-brand-50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-brand-900">Situação</span>
        <StatusBadge status={status} />
        <SlaBadge sla={sla} />
        {sla && sla.elapsedDays > 0 && <span className="text-xs text-muted">nesta situação há {sla.elapsedDays} {sla.elapsedDays === 1 ? 'dia' : 'dias'}</span>}
      </div>

      <div className="mt-3" role="img" aria-label={`Etapa ${step} de ${total}`}>
        <div className="flex gap-1">
          {MAIN_FLOW.map((s, i) => (
            <span key={s} title={s} className={cn('h-1.5 flex-1 rounded-full', i + 1 < step ? 'bg-brand-500' : i + 1 === step ? 'bg-brand-600' : 'bg-line')} />
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted">Etapa {step} de {total}</p>
      </div>

      {!locked && (
        <div className="mt-3">
          <button
            type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-800 hover:underline"
          >
            Mudar para outra situação <ChevronDown size={14} aria-hidden className={cn('transition-transform', showAll && 'rotate-180')} />
          </button>
          {showAll && (
            <div className="mt-2 flex flex-wrap gap-2">
              {Object.values(OrderStatus).filter((s) => s !== status).map((s) => (
                <button
                  key={s} type="button" onClick={() => onChange(s)}
                  className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-2 hover:border-brand-300"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
