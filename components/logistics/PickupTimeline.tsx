import React from 'react';
import { Check } from 'lucide-react';
import { PICKUP_LABEL, PICKUP_STEPS, pickupStepIndex } from '../../lib/logistics';
import type { PickupEvent, PickupStatus } from '../../types';

const brDateTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Linha do tempo da coleta: etapas concluídas com a data em que aconteceram. */
export const PickupTimeline = ({ status, events }: { status: PickupStatus; events: PickupEvent[] }) => {
  const current = pickupStepIndex(status);
  const when = (s: PickupStatus) => [...events].reverse().find((e) => e.status === s)?.createdAt;
  return (
    <ol className="grid grid-cols-4 gap-1" aria-label="Andamento da coleta">
      {PICKUP_STEPS.map((s, i) => {
        const done = i <= current;
        const at = done ? when(s) : undefined;
        return (
          <li key={s} className="min-w-0 text-center" aria-current={i === current ? 'step' : undefined}>
            <div className="flex items-center">
              <span className={`h-0.5 flex-1 ${i === 0 ? 'bg-transparent' : done ? 'bg-brand-500' : 'bg-line'}`} />
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-brand-600 text-white' : 'border border-line-strong bg-surface text-muted'}`}>
                {done && i < current ? <Check size={14} aria-hidden /> : i + 1}
              </span>
              <span className={`h-0.5 flex-1 ${i === PICKUP_STEPS.length - 1 ? 'bg-transparent' : i < current ? 'bg-brand-500' : 'bg-line'}`} />
            </div>
            <p className={`mt-1.5 text-[11px] font-semibold leading-tight sm:text-xs ${done ? 'text-ink' : 'text-muted'}`}>{PICKUP_LABEL[s]}</p>
            {at && <p className="text-[10px] text-muted sm:text-[11px]">{brDateTime(at)}</p>}
          </li>
        );
      })}
    </ol>
  );
};
