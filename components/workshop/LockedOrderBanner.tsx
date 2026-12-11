import React, { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button, Field, Modal, Textarea } from '../ui';
import { can } from '../../lib/permissions';
import type { ServiceOrder } from '../../types';

/**
 * Aviso de OS entregue (somente leitura). Só o administrador vê o botão de reabrir, e precisa informar o motivo
 * (fica no histórico da OS). Sem `order` entregue, não mostra nada.
 */
export const LockedOrderBanner = ({ order, onReopened, className }: { order: ServiceOrder; onReopened?: () => void; className?: string }) => {
  const { user, reopenOrder } = useApp();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const canReopen = can(user, 'orders.reopen');
  const valid = reason.trim().length >= 5;

  const reopen = async () => {
    setBusy(true);
    const ok = await reopenOrder(order.id, reason.trim());
    setBusy(false);
    if (ok) { setOpen(false); setReason(''); onReopened?.(); }
  };

  return (
    <>
      <div role="status" className={`flex flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-surface-2 px-4 py-3 text-sm ${className ?? ''}`}>
        <Lock size={18} className="shrink-0 text-ink-2" aria-hidden />
        <p className="min-w-0 flex-1 text-ink-2">
          <strong className="text-ink">OS entregue: somente leitura.</strong> Não é mais possível alterar dados, peças, etapas, fotos ou anotações.
        </p>
        {canReopen && <Button size="sm" variant="secondary" icon={<Unlock size={14} />} onClick={() => setOpen(true)}>Reabrir OS</Button>}
      </div>
      {canReopen && (
        <Modal
          open={open} onClose={() => setOpen(false)} title="Reabrir OS entregue" description={`${order.id} · ${order.model}`}
          footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button onClick={reopen} loading={busy} disabled={!valid}>Reabrir OS</Button></>}
        >
          <div className="space-y-3">
            <p className="text-sm text-ink-2">A OS volta para <strong>Pronto</strong> e pode ser editada de novo. O motivo e quem reabriu ficam registrados no histórico.</p>
            <Field label="Motivo da reabertura" hint="Mínimo de 5 caracteres.">
              {(p) => <Textarea {...p} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: entrega registrada por engano" />}
            </Field>
          </div>
        </Modal>
      )}
    </>
  );
};
