import React, { useMemo } from 'react';
import { Select } from '../ui';
import { AREA, indexLocations, SEM_LOCAL } from '../../lib/stockLocations';
import type { Part } from '../../types';

/**
 * Filtro por local (prateleira). Lista nativa, que no celular abre o seletor do aparelho:
 * áreas com "toda a área" e os locais dentro, cada um com a quantidade de peças.
 * Na contagem, `counted` mostra quantas já foram contadas (3/5).
 */
export const LocationSelect = ({
  parts, value, onChange, counted, className,
}: {
  parts: Pick<Part, 'id' | 'location'>[]; value: string; onChange: (v: string) => void;
  /** ids já contados — troca "(5)" por "(3/5)". */ counted?: (id: string) => boolean; className?: string;
}) => {
  const idx = useMemo(() => indexLocations(parts), [parts]);
  const tally = useMemo(() => {
    const t = new Map<string, { total: number; done: number }>();
    const bump = (k: string, id: string) => { const c = t.get(k) ?? { total: 0, done: 0 }; c.total++; if (counted?.(id)) c.done++; t.set(k, c); };
    for (const p of parts) {
      const l = (p.location || '').trim();
      bump('', p.id);
      if (!l) { bump(SEM_LOCAL, p.id); continue; }
      bump(l, p.id);
      bump(AREA + l.split(/[-/_.]/)[0].trim(), p.id);
    }
    return t;
  }, [parts, counted]);
  const n = (key: string) => { const c = tally.get(key) ?? { total: 0, done: 0 }; return counted ? `${c.done}/${c.total}` : String(c.total); };

  if (idx.groups.length === 0 && idx.others.length === 0) return null;
  return (
    <Select aria-label="Local" value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      <option value="">Todos os locais ({n('')})</option>
      {idx.semLocal > 0 && <option value={SEM_LOCAL}>Sem local ({n(SEM_LOCAL)})</option>}
      {idx.groups.map((g) => (
        <optgroup key={g.area} label={`Área ${g.area}`}>
          <option value={AREA + g.area}>Toda a área {g.area} ({n(AREA + g.area)})</option>
          {g.locations.map((l) => <option key={l.value} value={l.value}>{l.value} ({n(l.value)})</option>)}
        </optgroup>
      ))}
      {idx.others.length > 0 && (
        <optgroup label="Outros locais">
          {idx.others.map((l) => <option key={l.value} value={l.value}>{l.value} ({n(l.value)})</option>)}
        </optgroup>
      )}
    </Select>
  );
};
