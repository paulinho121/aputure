import React, { useEffect, useState } from 'react';
import { Button, Modal } from '../ui';
import { fetchMovements } from '../../lib/workshop';
import { STOCK_REASON_LABEL } from '../../lib/stock';
import { cn } from '../../lib/cn';
import type { Part, StockMovement } from '../../types';

/** Extrato da peça: toda entrada e saída, com motivo, documento de origem e responsável. */
export const StockMovementsModal = ({ part, onClose }: { part: Part | null; onClose: () => void }) => {
  const [rows, setRows] = useState<StockMovement[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!part) return;
    let cancelled = false;
    setRows(null);
    setFailed(false);
    fetchMovements(part.id).then((r) => !cancelled && setRows(r)).catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [part?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal
      open={!!part}
      onClose={onClose}
      title={part ? `Extrato — ${part.name}` : 'Extrato'}
      description={part ? `${part.code} · saldo atual ${part.quantity} un` : undefined}
      size="lg"
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}
    >
      {failed && <p className="text-sm text-red-600">Não foi possível carregar o extrato.</p>}
      {!failed && rows === null && <p className="text-sm text-muted">Carregando…</p>}
      {rows?.length === 0 && <p className="py-6 text-center text-sm text-muted">Nenhuma movimentação registrada ainda.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="py-2 pr-3 font-semibold">Data</th>
                <th className="py-2 pr-3 font-semibold">Motivo</th>
                <th className="py-2 pr-3 text-right font-semibold">Mov.</th>
                <th className="py-2 pr-3 text-right font-semibold">Saldo</th>
                <th className="py-2 font-semibold">Detalhe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {rows.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap py-2 pr-3 text-ink-2">{new Date(m.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="py-2 pr-3 text-ink">{STOCK_REASON_LABEL[m.reason] ?? m.reason}</td>
                  <td className={cn('py-2 pr-3 text-right font-semibold tabular-nums', m.delta > 0 ? 'text-green-700' : 'text-red-600')}>{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-ink-2">{m.balanceAfter}</td>
                  <td className="py-2 text-xs text-muted">{[m.refId, m.note, m.actorName].filter(Boolean).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
};
