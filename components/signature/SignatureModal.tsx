import React, { useRef, useState } from 'react';
import { PenLine } from 'lucide-react';
import { Button, Field, Input, Modal, toast } from '../ui';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';
import { SIGNATURE_LABEL, SIGNATURE_STATEMENT, isValidSignatureImage, signOrder } from '../../lib/signatures';
import type { SignatureKind } from '../../types';

/** Coleta a assinatura do cliente (entrega o aparelho para ele assinar na tela). */
export const SignatureModal = ({
  open, onClose, orderId, kind, defaultName, onSigned,
}: {
  open: boolean;
  onClose: () => void;
  orderId: string;
  kind: SignatureKind;
  defaultName?: string;
  onSigned?: () => void;
}) => {
  const pad = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState(defaultName ?? '');
  const [hasInk, setHasInk] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const png = pad.current?.toPng();
    if (!png || !isValidSignatureImage(png)) { toast.error('Peça ao cliente para assinar no quadro.'); return; }
    setBusy(true);
    try {
      await signOrder(orderId, kind, name, png);
      toast.success('Assinatura registrada.');
      onSigned?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não consegui registrar a assinatura.');
    } finally { setBusy(false); }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={`Assinatura — ${SIGNATURE_LABEL[kind]}`}
      description={`OS ${orderId}`}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button icon={<PenLine size={16} />} onClick={submit} loading={busy} disabled={!hasInk || name.trim().length < 2}>Confirmar assinatura</Button>
        </>
      )}
    >
      <div className="space-y-4">
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-ink-2">{SIGNATURE_STATEMENT[kind]}</p>
        <Field label="Nome de quem assina">
          {(f) => <Input {...f} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />}
        </Field>
        <SignaturePad ref={pad} onChange={setHasInk} disabled={busy} />
      </div>
    </Modal>
  );
};
