import { useEffect, useState } from 'react';
import { Button, Field, Input, Modal } from '../ui';
import type { Part } from '../../types';

interface Props {
  part: Part | null;
  onClose: () => void;
  onSave: (partId: string, newQty: number, note: string) => Promise<boolean>;
}

/** Ajuste manual do saldo físico: o motivo é obrigatório e fica no extrato da peça. */
export const AdjustStockModal = ({ part, onClose, onSave }: Props) => {
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (part) { setQty(String(part.quantity)); setNote(''); }
  }, [part]);

  const n = Number(qty);
  const delta = part && qty.trim() !== '' && Number.isFinite(n) ? n - part.quantity : 0;
  const valid = !!part && qty.trim() !== '' && Number.isInteger(n) && n >= 0 && note.trim().length >= 3 && delta !== 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!part || !valid) return;
    setSaving(true);
    const ok = await onSave(part.id, n, note.trim());
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Modal
      open={!!part}
      onClose={onClose}
      title="Ajustar saldo"
      description={part ? `${part.name} · SKU ${part.code}` : undefined}
      size="sm"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="adjust-stock-form" loading={saving} disabled={!valid}>Salvar ajuste</Button>
      </>}
    >
      <form id="adjust-stock-form" onSubmit={submit} className="space-y-4">
        <p className="text-sm text-ink-2">
          Saldo atual no estoque: <strong className="text-ink">{part?.quantity}</strong>. Use para corrigir diferenças; entradas de compra vão em “Recebimento”.
        </p>
        <Field label="Novo saldo" required hint={delta !== 0 ? `${delta > 0 ? '+' : ''}${delta} em relação ao saldo atual` : undefined}>
          {(p) => <Input {...p} type="number" min={0} step={1} value={qty} onChange={(e) => setQty(e.target.value)} />}
        </Field>
        <Field label="Motivo do ajuste" required hint="Aparece no extrato. Ex.: peça quebrada no manuseio, achada na prateleira.">
          {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />}
        </Field>
      </form>
    </Modal>
  );
};
