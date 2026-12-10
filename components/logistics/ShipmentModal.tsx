import React, { useEffect, useState } from 'react';
import { Button, Field, Input, Modal, toast } from '../ui';
import { CARRIERS, normalizeCode, registerShipment, trackingLink } from '../../lib/logistics';
import type { ServiceOrder } from '../../types';

/** Registra o envio da OS ao cliente: transportadora, código de rastreio e previsão. */
export const ShipmentModal = ({
  order, onClose, onSaved,
}: { order: ServiceOrder | null; onClose: () => void; onSaved: (order: ServiceOrder) => void }) => {
  const [carrier, setCarrier] = useState('');
  const [code, setCode] = useState('');
  const [url, setUrl] = useState('');
  const [eta, setEta] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!order) return;
    setCarrier(order.shippingCarrier ?? ''); setCode(order.shippingCode ?? ''); setUrl(order.shippingUrl ?? '');
    setEta(order.deliveryEta ?? ''); setError('');
  }, [order]);

  if (!order) return null;
  const editing = !!order.shippedAt;
  const link = trackingLink({ carrier, code, url });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!carrier.trim()) return setError('Informe a transportadora.');
    if (url.trim() && !/^https:\/\/\S+$/i.test(url.trim())) return setError('O link deve começar com https://');
    setBusy(true); setError('');
    try {
      await registerShipment(order.id, { carrier: carrier.trim(), code, url: url.trim(), eta });
      toast.success(editing ? 'Envio atualizado.' : 'Envio registrado.');
      onSaved({ ...order, shippingCarrier: carrier.trim(), shippingCode: normalizeCode(code) || undefined, shippingUrl: url.trim() || undefined, deliveryEta: eta || undefined, shippedAt: order.shippedAt ?? new Date().toISOString() });
      onClose();
    } catch (err: any) { setError(err?.message || 'Não foi possível registrar o envio.'); }
    finally { setBusy(false); }
  };

  const undo = async () => {
    setBusy(true);
    try {
      await registerShipment(order.id, null);
      toast.success('Envio desfeito.');
      onSaved({ ...order, shippingCarrier: undefined, shippingCode: undefined, shippingUrl: undefined, shippedAt: undefined, deliveryEta: undefined });
      onClose();
    } catch (err: any) { setError(err?.message || 'Não foi possível desfazer.'); }
    finally { setBusy(false); }
  };

  return (
    <Modal
      open onClose={onClose} title={editing ? 'Editar envio' : 'Registrar envio'} description={`${order.id} · ${order.model}`}
      footer={<>
        {editing && <Button variant="ghost" onClick={undo} disabled={busy}>Desfazer envio</Button>}
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="shipment-form" loading={busy}>{editing ? 'Salvar' : 'Registrar envio'}</Button>
      </>}
    >
      <form id="shipment-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-ink-2">O cliente vê o código e o botão de rastrear no link de acompanhamento da OS.</p>
        <Field label="Transportadora" required>
          {(p) => <>
            <Input {...p} list="ship-carriers" value={carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={60} placeholder="Correios, Jadlog…" autoFocus />
            <datalist id="ship-carriers">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist>
          </>}
        </Field>
        <Field label="Código de rastreio" hint="Ex.: AA123456789BR">{(p) => <Input {...p} value={code} onChange={(e) => setCode(e.target.value)} className="font-mono" maxLength={60} autoComplete="off" />}</Field>
        <Field label="Link de rastreio" hint={link && !url ? 'Link dos Correios montado pelo código.' : 'Opcional. Para outras transportadoras, cole o endereço (https://…).'}>
          {(p) => <Input {...p} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}
        </Field>
        <Field label="Previsão de entrega">{(p) => <Input {...p} type="date" value={eta} onChange={(e) => setEta(e.target.value)} />}</Field>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </form>
    </Modal>
  );
};
