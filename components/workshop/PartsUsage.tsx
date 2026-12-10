import { useMemo, useState } from 'react';
import { AlertTriangle, Check, PackageCheck, Undo2 } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, confirmAction } from '../ui';
import { usageRows, type UsageRow } from '../../lib/stock';
import type { Part, ServiceOrder } from '../../types';

interface Props {
  order: ServiceOrder;
  parts: Part[];
  /** Perfil que trabalha na bancada (técnico/admin). */
  canWork: boolean;
  onConfirm: (partId: string, qty: number) => Promise<boolean>;
  onConfirmAll: () => Promise<boolean>;
  onUndo: (partId: string, qty: number) => Promise<boolean>;
}

const Row = ({ row, locked, canWork, busy, onConfirm, onUndo }: {
  row: UsageRow; locked: boolean; canWork: boolean; busy: boolean;
  onConfirm: (qty: number) => void; onUndo: (qty: number) => void;
}) => {
  const [qty, setQty] = useState(row.pending);
  const max = row.onHand === null ? 0 : Math.min(row.pending, row.onHand);
  const value = Math.min(Math.max(1, qty || 1), Math.max(1, row.pending));
  const noStock = row.pending > 0 && !row.missing && row.onHand !== null && row.onHand < 1;
  const partial = row.pending > 0 && !row.enough && !noStock && !row.missing;

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0">
        <p className="truncate font-medium text-ink">{row.name}</p>
        <p className="text-xs text-muted">
          {row.code && <span className="font-mono">{row.code} · </span>}
          confirmadas {row.consumed} de {row.qty}
          {row.onHand !== null && row.pending > 0 && <> · saldo físico {row.onHand}</>}
        </p>
        {row.pending > 0 && !row.missing && !row.enough && (
          <p className="mt-1 flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400">
            <AlertTriangle size={12} aria-hidden />
            {noStock ? 'Sem saldo no estoque — avise o atendimento para pedir a peça.' : `Saldo cobre só ${row.onHand} de ${row.pending} — avise o atendimento para pedir o restante.`}
          </p>
        )}
        {row.missing && row.pending > 0 && <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">Essa peça foi excluída do cadastro de estoque.</p>}
      </div>

      <div className="flex items-center gap-2">
        {row.pending === 0 ? (
          <Badge tone="success"><Check size={12} aria-hidden /> baixada do estoque</Badge>
        ) : canWork && !locked ? (
          <>
            {row.pending > 1 && (
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <span className="sr-only">Quantidade usada de {row.name}</span>
                <input
                  type="number" min={1} max={row.pending} value={value}
                  onChange={(e) => setQty(parseInt(e.target.value, 10))}
                  className="h-8 w-16 rounded-lg border border-line-strong bg-surface px-2 text-center text-sm text-ink"
                />
                <span aria-hidden>de {row.pending}</span>
              </label>
            )}
            <Button size="sm" disabled={busy || row.missing || max < 1 || value > max} onClick={() => onConfirm(row.pending > 1 ? value : 1)} icon={<PackageCheck size={14} aria-hidden />}>
              Confirmar uso
            </Button>
          </>
        ) : (
          <Badge tone="warning">{partial ? 'saldo parcial' : 'reservada'}</Badge>
        )}
        {row.consumed > 0 && canWork && !locked && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onUndo(row.consumed)} aria-label={`Desfazer confirmação de ${row.name}`} icon={<Undo2 size={14} aria-hidden />}>
            Desfazer
          </Button>
        )}
      </div>
    </li>
  );
};

/** Bancada: o técnico confirma cada peça usada; só então ela sai do estoque. */
export const PartsUsage = ({ order, parts, canWork, onConfirm, onConfirmAll, onUndo }: Props) => {
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => usageRows(order, parts), [order, parts]);
  if (rows.length === 0) return null;

  const closed = order.status === 'Entregue' || order.status === 'Devolução';
  // Pronta: dá para desfazer só voltando o status (o banco também exige isso).
  const locked = closed || order.status === 'Pronto';
  const pendingRows = rows.filter((r) => r.pending > 0);
  const allReady = pendingRows.length > 1 && pendingRows.every((r) => r.enough && !r.missing);

  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  const description = pendingRows.length === 0
    ? 'Todas as peças foram confirmadas e baixadas do estoque.'
    : closed ? 'OS encerrada: o que não foi confirmado voltou a ficar disponível.'
      : canWork ? 'Reservadas pelo orçamento — saem do estoque quando você confirma o uso.' : 'Reservadas pelo orçamento — saem do estoque quando o técnico confirma o uso.';

  return (
    <Card>
      <CardHeader
        title="Peças da OS"
        description={description}
        action={canWork && !locked && allReady ? (
          <Button size="sm" variant="secondary" loading={busy} onClick={() => run(onConfirmAll)} icon={<PackageCheck size={14} aria-hidden />}>
            Confirmar todas
          </Button>
        ) : undefined}
      />
      <CardBody>
        <ul className="divide-y divide-line/60 text-sm">
          {rows.map((row) => (
            <Row
              key={`${row.partId}-${row.consumed}-${row.pending}`}
              row={row} locked={locked} canWork={canWork} busy={busy}
              onConfirm={(q) => run(() => onConfirm(row.partId, q))}
              onUndo={async (q) => {
                const ok = await confirmAction({
                  title: 'Desfazer a confirmação?',
                  message: `${q}× ${row.name} voltam ao estoque e a peça fica reservada de novo na OS.`,
                  confirmLabel: 'Desfazer',
                });
                if (ok) await run(() => onUndo(row.partId, q));
              }}
            />
          ))}
        </ul>
        {!canWork && pendingRows.length > 0 && !closed && (
          <p className="mt-3 text-xs text-muted">Quem confirma o uso das peças é o técnico, na bancada.</p>
        )}
      </CardBody>
    </Card>
  );
};
