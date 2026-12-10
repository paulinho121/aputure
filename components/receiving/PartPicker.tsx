import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Input } from '../ui';
import { formatNcm } from '../../lib/ncm';
import type { Part } from '../../types';

/** Busca a peça por nome, SKU interno, SKU do fabricante ou NCM; ou pede para cadastrar uma nova. */
export const PartPicker = ({ parts, onPick, onNew, label = 'Buscar peça' }: {
  parts: Part[]; onPick: (part: Part) => void; onNew: (name: string) => void; label?: string;
}) => {
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');

  const matches = useMemo(() => {
    if (term.length < 2) return [];
    return parts
      .filter((p) => p.name.toLowerCase().includes(term) || p.code.toLowerCase().includes(term)
        || (p.skuManufacturer ?? '').toLowerCase().includes(term) || (digits.length >= 4 && (p.ncm ?? '').startsWith(digits)))
      .slice(0, 8);
  }, [parts, term, digits]);

  return (
    <div className="relative">
      <div className="relative">
        <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input
          aria-label={label} placeholder="Nome, SKU interno, SKU do fabricante ou NCM…" className="pl-9"
          value={q} onChange={(e) => setQ(e.target.value)} role="combobox" aria-expanded={term.length >= 2} aria-controls="part-picker-list"
        />
      </div>
      {term.length >= 2 && (
        <ul id="part-picker-list" role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-pop">
          {matches.map((p) => (
            <li key={p.id} role="option" aria-selected={false}>
              <button type="button" onClick={() => { onPick(p); setQ(''); }} className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none">
                <span className="font-medium text-ink">{p.name}</span>
                <span className="text-xs text-muted">
                  <span className="font-mono">{p.code}</span>
                  {p.skuManufacturer && <> · fab. <span className="font-mono">{p.skuManufacturer}</span></>}
                  {p.ncm && <> · NCM {formatNcm(p.ncm)}</>} · saldo {p.quantity}
                </span>
              </button>
            </li>
          ))}
          <li role="option" aria-selected={false}>
            <button type="button" onClick={() => { onNew(q.trim()); setQ(''); }} className="flex w-full items-center gap-2 border-t border-line px-3 py-2 text-left text-sm font-medium text-brand-700 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none dark:text-brand-300">
              <Plus size={14} aria-hidden /> Cadastrar “{q.trim()}” como peça nova
            </button>
          </li>
        </ul>
      )}
    </div>
  );
};
