import React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '../../lib/cn';
import { STATUS_FILTERS, type OrderFilter } from '../../lib/orderFilters';

const LABELS: Record<string, string> = { abertas: 'Em aberto', atrasadas: 'Atrasadas', todas: 'Todas' };

/** Chips de situação com contador. Situações sem nenhuma OS não aparecem (a não ser a escolhida), para a fila não virar um muro de botões. */
export const OrderFilterBar = ({ value, counts, onChange }: { value: OrderFilter; counts: Record<OrderFilter, number>; onChange: (f: OrderFilter) => void }) => {
  const filters: OrderFilter[] = ['abertas', 'atrasadas', ...STATUS_FILTERS, 'todas'];
  const visible = filters.filter((f) => f === value || f === 'abertas' || f === 'todas' || counts[f] > 0);
  return (
    <div role="group" aria-label="Filtrar por situação" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      {visible.map((f) => {
        const active = f === value;
        const late = f === 'atrasadas';
        return (
          <button
            key={f}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(f)}
            className={cn(
              'inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-medium transition-colors',
              active
                ? late ? 'border-red-600 bg-red-600 text-white' : 'border-brand-600 bg-brand-600 text-white'
                : late && counts[f] > 0 ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' : 'border-line bg-surface text-ink-2 hover:bg-surface-2',
            )}
          >
            {late && <Clock size={13} aria-hidden />}
            {LABELS[f] ?? f}
            <span className={cn('rounded-full px-1.5 text-xs tabular-nums', active ? 'bg-white/20' : 'bg-surface-2 text-muted')}>{counts[f]}</span>
          </button>
        );
      })}
    </div>
  );
};
