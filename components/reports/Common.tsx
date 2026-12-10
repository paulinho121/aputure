import React from 'react';
import { Download } from 'lucide-react';
import { Button, Input, Select } from '../ui';
import { downloadCsv, PERIOD_LABEL, toCsv, type PeriodId } from '../../lib/reports';

export const PeriodPicker = ({
  value, onChange, start, end, onRange,
}: {
  value: PeriodId; onChange: (id: PeriodId) => void;
  start: string; end: string; onRange: (start: string, end: string) => void;
}) => (
  <div className="flex flex-wrap items-center gap-2">
    <Select aria-label="Período" className="w-auto" value={value} onChange={(e) => onChange(e.target.value as PeriodId)}>
      {(Object.keys(PERIOD_LABEL) as PeriodId[]).map((id) => <option key={id} value={id}>{PERIOD_LABEL[id]}</option>)}
    </Select>
    {value === 'custom' && (
      <>
        <Input aria-label="De" type="date" className="w-auto" value={start} max={end || undefined} onChange={(e) => onRange(e.target.value, end)} />
        <span className="text-muted" aria-hidden>até</span>
        <Input aria-label="Até" type="date" className="w-auto" value={end} min={start || undefined} onChange={(e) => onRange(start, e.target.value)} />
      </>
    )}
  </div>
);

/** Botão que baixa a tabela como planilha (CSV aberto direto no Excel). */
export const ExportButton = ({ filename, headers, rows, disabled }: { filename: string; headers: string[]; rows: unknown[][]; disabled?: boolean }) => (
  <Button variant="secondary" size="sm" icon={<Download size={14} />} disabled={disabled || rows.length === 0}
    onClick={() => downloadCsv(`${filename}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(headers, rows))}>
    Exportar planilha
  </Button>
);

/** Tabela simples e rolável, com cabeçalho acessível. */
export const DataTable = ({
  columns, rows, empty = 'Nada para mostrar neste período.',
}: { columns: { label: string; align?: 'right' }[]; rows: React.ReactNode[][]; empty?: string }) =>
  rows.length === 0 ? <p className="py-6 text-center text-sm text-muted">{empty}</p> : (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-muted">
          <tr>{columns.map((c) => <th key={c.label} scope="col" className={`pb-2 pr-3 font-semibold ${c.align === 'right' ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line/60">
          {rows.map((r, i) => (
            <tr key={i}>{r.map((cell, j) => <td key={j} className={`py-2.5 pr-3 ${columns[j]?.align === 'right' ? 'text-right tabular-nums' : ''}`}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );

/** Barras horizontais de proporção (sem biblioteca: leves e legíveis em qualquer tema). */
export const BarList = ({ items, format = (n: number) => String(n) }: { items: { label: string; value: number }[]; format?: (n: number) => string }) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.label}>
          <div className="mb-1 flex justify-between gap-3 text-sm"><span className="truncate text-ink-2">{i.label}</span><span className="shrink-0 font-semibold tabular-nums text-ink">{format(i.value)}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-brand-500" style={{ width: `${(i.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
};

export const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-2">{children}</p>
);
