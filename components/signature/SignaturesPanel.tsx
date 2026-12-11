import React, { useState } from 'react';
import { PenLine, Trash2 } from 'lucide-react';
import { Badge, Button, Field, Modal, Textarea, toast } from '../ui';
import { SignatureModal } from './SignatureModal';
import { SIGNATURE_LABEL, removeSignature } from '../../lib/signatures';
import type { OrderSignature, SignatureKind } from '../../types';

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const KINDS: SignatureKind[] = ['entry', 'delivery'];

/** Assinaturas do cliente na OS: coletar (entrada/entrega), ver quem assinou e, o administrador, remover por engano. */
export const SignaturesPanel = ({
  orderId, clientName, signatures, onChanged, locked, canCollect, canRemove,
}: {
  orderId: string;
  clientName?: string;
  signatures: OrderSignature[];
  onChanged: () => void | Promise<void>;
  locked: boolean;
  canCollect: boolean;
  canRemove: boolean;
}) => {
  const [signing, setSigning] = useState<SignatureKind | null>(null);
  const [removing, setRemoving] = useState<SignatureKind | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const doRemove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await removeSignature(orderId, removing, reason);
      toast.success('Assinatura removida.');
      setRemoving(null); setReason('');
      await onChanged();
    } catch (err: any) { toast.error(err?.message || 'Não consegui remover.'); }
    finally { setBusy(false); }
  };

  return (
    <section aria-label="Assinaturas do cliente" className="rounded-xl border border-line p-4">
      <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink"><PenLine size={16} aria-hidden /> Assinaturas do cliente</h4>
      <ul className="grid gap-3 sm:grid-cols-2">
        {KINDS.map((kind) => {
          const s = signatures.find((x) => x.kind === kind);
          return (
            <li key={kind} className="rounded-lg bg-surface-2 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-muted">{SIGNATURE_LABEL[kind]}</p>
                {s ? <Badge tone="success">Assinada</Badge> : <Badge>Pendente</Badge>}
              </div>
              {s ? (
                <>
                  <img src={s.image} alt={`Assinatura de ${s.signerName}`} className="h-20 w-full rounded border border-line bg-white object-contain" />
                  <p className="mt-1.5 text-xs text-ink-2">{s.signerName} · {fmt(s.createdAt)}{s.signedByName ? ` · coletada por ${s.signedByName}` : ''}</p>
                  <p className="text-[10px] text-muted" title="Código de verificação (SHA-256) dos dados desta assinatura">Código: {s.imageHash.slice(0, 16)}…</p>
                  {canRemove && !locked && (
                    <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} className="mt-1" onClick={() => setRemoving(kind)}>Remover</Button>
                  )}
                </>
              ) : canCollect && !locked ? (
                <Button size="sm" icon={<PenLine size={14} />} onClick={() => setSigning(kind)}>Coletar assinatura</Button>
              ) : (
                <p className="text-xs text-muted">{locked ? 'OS entregue: não é mais possível coletar.' : 'Sem assinatura.'}</p>
              )}
            </li>
          );
        })}
      </ul>

      {signing && (
        <SignatureModal open onClose={() => setSigning(null)} orderId={orderId} kind={signing} defaultName={clientName} onSigned={() => void onChanged()} />
      )}
      <Modal
        open={!!removing} onClose={() => { if (!busy) { setRemoving(null); setReason(''); } }} title="Remover assinatura"
        description="Use só se a assinatura foi colhida por engano. Fica registrado no histórico da OS."
        footer={<><Button variant="ghost" onClick={() => { setRemoving(null); setReason(''); }} disabled={busy}>Cancelar</Button><Button variant="danger" onClick={doRemove} loading={busy} disabled={reason.trim().length < 5}>Remover assinatura</Button></>}
      >
        <Field label="Motivo">
          {(f) => <Textarea {...f} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} />}
        </Field>
      </Modal>
    </section>
  );
};
