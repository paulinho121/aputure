import React, { useEffect, useMemo, useState } from 'react';
import { Button, Field, Input, Modal, toast } from '../ui';
import { applyStockCount } from '../../lib/workshop';
import { cn } from '../../lib/cn';
import type { Part } from '../../types';

const LIMIT = 200;

/**
 * Contagem de inventário: o técnico filtra uma prateleira/marca, digita o que
 * contou, vê a diferença e aplica tudo de uma vez. Cada ajuste vira uma linha
 * "Contagem de inventário" no extrato da peça.
 */
export const StockCountModal = ({
  open, onClose, parts, onApplied,
}: { open: boolean; onClose: () => void; parts: Part[]; onApplied: () => void | Promise<void> }) => {
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (open) { setCounted({}); setNote(''); } }, [open]);

  const visible = parts.slice(0, LIMIT);
  const changes = useMemo(
    () => Object.entries(counted)
      .filter(([, v]) => v !== '' && Number.isInteger(Number(v)) && Number(v) >= 0)
      .map(([partId, v]) => ({ partId, counted: Number(v) }))
      .filter((c) => parts.find((p) => p.id === c.partId && Number(p.quantity) !== c.counted)),
    [counted, parts],
  );

  const apply = async () => {
    if (changes.length === 0) return;
    setSaving(true);
    try {
      const n = await applyStockCount(changes, note);
      toast.success(`${n} peça(s) ajustada(s) pela contagem.`);
      await onApplied();
      onClose();
    } catch (err: any) {
      toast.error('Não foi possível aplicar a contagem: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open} onClose={onClose} size="xl" title="Contagem de inventário"
      description="Digite a quantidade contada. Só as peças com diferença serão ajustadas."
      footer={
        <>
          <span className="mr-auto text-sm text-muted">{changes.length} ajuste(s) pendente(s)</span>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={apply} loading={saving} disabled={changes.length === 0}>Aplicar contagem</Button>
        </>
      }
    >
      <p className="mb-3 text-xs text-muted">
        A lista segue os filtros da tela de Estoque (marca e busca): filtre uma prateleira e conte por partes.
        {parts.length > LIMIT && ` Mostrando as primeiras ${LIMIT} de ${parts.length}; refine o filtro para ver as demais.`}
      </p>
      <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-line">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-surface-2 text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Peça</th>
              <th className="px-3 py-2 font-semibold">Local</th>
              <th className="px-3 py-2 text-right font-semibold">Sistema</th>
              <th className="px-3 py-2 text-right font-semibold">Contado</th>
              <th className="px-3 py-2 text-right font-semibold">Diferença</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/60">
            {visible.map((p) => {
              const raw = counted[p.id] ?? '';
              const valid = raw !== '' && Number.isInteger(Number(raw)) && Number(raw) >= 0;
              const diff = valid ? Number(raw) - Number(p.quantity) : null;
              return (
                <tr key={p.id}>
                  <td className="px-3 py-2"><p className="font-medium text-ink">{p.name}</p><p className="font-mono text-xs text-muted">{p.code}</p></td>
                  <td className="px-3 py-2 text-ink-2">{p.location}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-2">{p.quantity}</td>
                  <td className="px-3 py-2 text-right">
                    <Input
                      type="number" min={0} step={1} inputMode="numeric" aria-label={`Quantidade contada de ${p.name}`}
                      value={raw} invalid={raw !== '' && !valid}
                      onChange={(e) => setCounted((c) => ({ ...c, [p.id]: e.target.value }))}
                      className="ml-auto h-9 w-24 text-right"
                    />
                  </td>
                  <td className={cn('px-3 py-2 text-right font-semibold tabular-nums', diff === null || diff === 0 ? 'text-muted' : diff > 0 ? 'text-green-700' : 'text-red-600')}>
                    {diff === null ? '—' : diff > 0 ? `+${diff}` : diff}
                  </td>
                </tr>
              );
            })}
            {visible.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted">Nenhuma peça no filtro atual.</td></tr>}
          </tbody>
        </table>
      </div>
      <Field label="Observação (opcional)" className="mt-4">
        {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Ex.: contagem da prateleira A1 — dezembro" />}
      </Field>
    </Modal>
  );
};
