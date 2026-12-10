import React, { useEffect, useMemo, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, Select, Textarea, toast } from '../ui';
import { PickupTimeline } from './PickupTimeline';
import { addressLine, CARRIERS, fetchPickupEvents, PICKUP_LABEL, PICKUP_STEPS, PICKUP_TONE, pickupMessage, staffUpdatePickup } from '../../lib/logistics';
import { whatsappUrl } from '../../lib/notifications';
import { logNotification } from '../../lib/workshop';
import type { PickupEvent, PickupRequest, PickupStatus, ServiceOrder } from '../../types';

const STATUSES: PickupStatus[] = [...PICKUP_STEPS, 'cancelled'];
const brDate = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');

/** Tratamento da coleta pela equipe: agenda, transportadora, código de rastreio e recebimento. */
export const PickupManageModal = ({
  pickup, onClose, onSaved, orders,
}: { pickup: PickupRequest | null; onClose: () => void; onSaved: () => void; orders: ServiceOrder[] }) => {
  const [status, setStatus] = useState<PickupStatus>('requested');
  const [carrier, setCarrier] = useState('');
  const [code, setCode] = useState('');
  const [url, setUrl] = useState('');
  const [date, setDate] = useState('');
  const [orderId, setOrderId] = useState('');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [events, setEvents] = useState<PickupEvent[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pickup) return;
    setStatus(pickup.status); setCarrier(pickup.carrier ?? ''); setCode(pickup.trackingCode ?? ''); setUrl(pickup.trackingUrl ?? '');
    setDate(pickup.scheduledFor ?? pickup.preferredDate ?? ''); setOrderId(pickup.orderId ?? ''); setMessage(pickup.cancelReason ?? ''); setNotes(pickup.staffNotes ?? '');
    fetchPickupEvents([pickup.id]).then(setEvents).catch(() => setEvents([]));
  }, [pickup]);

  const openOrders = useMemo(() => [...orders].sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, 200), [orders]);
  const draft: PickupRequest | null = pickup && {
    ...pickup, status, carrier: carrier || undefined, trackingCode: code.replace(/\s+/g, '').toUpperCase() || undefined,
    trackingUrl: url || undefined, scheduledFor: date || undefined, orderId: orderId || undefined, cancelReason: message || undefined,
  };
  const wa = draft ? whatsappUrl(draft.contactPhone, pickupMessage(draft)) : null;

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pickup) return;
    setBusy(true);
    try {
      await staffUpdatePickup(pickup.id, {
        status, carrier, trackingCode: code, trackingUrl: url, scheduledFor: status === 'requested' ? undefined : date || undefined,
        orderId, message, staffNotes: notes,
      });
      toast.success('Coleta atualizada.');
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível salvar.');
    } finally { setBusy(false); }
  };

  const notify = () => {
    if (!wa || !draft) return;
    window.open(wa, '_blank', 'noopener,noreferrer');
    if (draft.orderId) void logNotification(draft.orderId, 'WhatsApp', pickupMessage(draft)).catch(() => {});
  };

  if (!pickup) return null;
  const needsDate = status === 'scheduled';

  return (
    <Modal
      open onClose={onClose} size="lg" title={`Coleta ${pickup.code}`}
      description={`${pickup.brand ? pickup.brand + ' ' : ''}${pickup.model}${pickup.serialNumber ? ' · série ' + pickup.serialNumber : ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Fechar</Button>
          <Button variant="secondary" icon={<MessageCircle size={16} />} onClick={notify} disabled={!wa} title={wa ? 'Abre o WhatsApp com a mensagem pronta (salve antes se mudou algo)' : 'Telefone inválido'}>Avisar cliente</Button>
          <Button type="submit" form="pickup-manage" loading={busy}>Salvar</Button>
        </>
      }
    >
      <form id="pickup-manage" onSubmit={save} className="space-y-5" noValidate>
        <div className="rounded-lg border border-line bg-surface-2/60 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{pickup.contactName}</p>
            <Badge tone={PICKUP_TONE[pickup.status]} dot>{PICKUP_LABEL[pickup.status]}</Badge>
          </div>
          <p className="text-ink-2">{pickup.contactPhone} · {pickup.packages} volume(s){pickup.preferredDate ? ` · prefere ${brDate(pickup.preferredDate)}` : ''}</p>
          <p className="mt-1 text-ink-2">{addressLine(pickup)}</p>
          <p className="mt-2 text-ink"><b>Defeito:</b> {pickup.problem}</p>
          {pickup.notes && <p className="text-ink-2"><b>Obs. do cliente:</b> {pickup.notes}</p>}
        </div>

        {pickup.status !== 'cancelled' && <PickupTimeline status={pickup.status} events={events} />}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Situação" required>
            {(p) => <Select {...p} value={status} onChange={(e) => setStatus(e.target.value as PickupStatus)}>{STATUSES.map((s) => <option key={s} value={s}>{PICKUP_LABEL[s]}</option>)}</Select>}
          </Field>
          <Field label="Data da coleta" required={needsDate} hint={needsDate ? undefined : 'Dia combinado com o cliente.'}>
            {(p) => <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Transportadora">
            {(p) => <>
              <Input {...p} list="pickup-carriers" value={carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={60} placeholder="Correios, Jadlog…" />
              <datalist id="pickup-carriers">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist>
            </>}
          </Field>
          <Field label="Código de rastreio">{(p) => <Input {...p} value={code} onChange={(e) => setCode(e.target.value)} className="font-mono" maxLength={60} autoComplete="off" />}</Field>
          <Field label="Link de rastreio" className="sm:col-span-2" hint="Opcional. Para os Correios o link é montado pelo código; para outras transportadoras cole o endereço (https://…).">
            {(p) => <Input {...p} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}
          </Field>
          {status === 'received' && (
            <Field label="OS aberta para o equipamento" className="sm:col-span-2" hint="Ligue a coleta à OS (o cliente vê o número).">
              {(p) => <Select {...p} value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                <option value="">Ainda sem OS</option>
                {openOrders.map((o) => <option key={o.id} value={o.id}>{o.id} — {o.model}</option>)}
              </Select>}
            </Field>
          )}
          {status === 'cancelled' && (
            <Field label="Motivo do cancelamento" required className="sm:col-span-2" hint="O cliente verá este texto.">
              {(p) => <Input {...p} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={300} />}
            </Field>
          )}
          <Field label="Anotações internas" className="sm:col-span-2" hint="Só a equipe vê.">
            {(p) => <Textarea {...p} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />}
          </Field>
        </div>

        {events.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-ink-2">Histórico ({events.length})</summary>
            <ul className="mt-2 space-y-1 text-xs text-muted">
              {[...events].reverse().map((e) => <li key={e.id}>{new Date(e.createdAt).toLocaleString('pt-BR')} · {e.summary}{e.actorName ? ` — ${e.actorName}` : ''}</li>)}
            </ul>
          </details>
        )}
      </form>
    </Modal>
  );
};
