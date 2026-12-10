import React, { useEffect, useState } from 'react';
import { Button, Field, Input, Modal, Select, Textarea, toast } from '../ui';
import { fetchMyContact } from '../../lib/warranty';
import { addDaysISO, formatCep, onlyDigits, requestPickup, todayISO, validatePickup, type PickupErrors, type PickupForm } from '../../lib/logistics';
import type { PickupRequest, ProductRegistration } from '../../types';

const EMPTY: PickupForm = {
  registrationId: '', brand: '', model: '', serial: '', problem: '', name: '', phone: '',
  zip: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '', packages: 1, preferred: '', notes: '',
};

/** Pedido de coleta pelo cliente: produto, defeito, endereço e data preferida. */
export const PickupRequestModal = ({
  open, onClose, userId, products, previous, initialProductId, onDone,
}: {
  open: boolean; onClose: () => void; userId: string;
  products: ProductRegistration[]; previous: PickupRequest[]; initialProductId?: string; onDone: () => void;
}) => {
  const [f, setF] = useState<PickupForm>(EMPTY);
  const [errors, setErrors] = useState<PickupErrors>({});
  const [busy, setBusy] = useState(false);
  const [cepBusy, setCepBusy] = useState(false);
  const set = (k: keyof PickupForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  const pickProduct = (id: string, base?: PickupForm) => {
    const r = products.find((p) => p.id === id);
    setF((s) => ({ ...(base ?? s), registrationId: id, brand: r?.brand ?? '', model: r?.model ?? '', serial: r?.serialNumber ?? '' }));
  };

  useEffect(() => {
    if (!open) return;
    setErrors({});
    // Reaproveita o endereço da última coleta para o cliente não digitar de novo.
    const last = previous[0];
    const base: PickupForm = {
      ...EMPTY,
      ...(last ? {
        name: last.contactName, phone: last.contactPhone, zip: last.zipCode, street: last.street, number: last.number,
        complement: last.complement ?? '', neighborhood: last.neighborhood, city: last.city, state: last.state,
      } : {}),
    };
    setF(base);
    if (initialProductId) pickProduct(initialProductId, base);
    if (!last) {
      fetchMyContact(userId).then((c) => setF((s) => ({ ...s, name: s.name || c.name || '', phone: s.phone || c.phone || '' }))).catch(() => {});
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const lookupCep = async (raw: string) => {
    const cep = onlyDigits(raw);
    if (cep.length !== 8) return;
    setCepBusy(true);
    try {
      const data = await (await fetch(`https://viacep.com.br/ws/${cep}/json/`)).json();
      if (!data.erro) {
        setF((s) => ({ ...s, street: s.street || data.logradouro || '', neighborhood: s.neighborhood || data.bairro || '', city: data.localidade || s.city, state: data.uf || s.state }));
      }
    } catch { /* o cliente preenche à mão */ } finally { setCepBusy(false); }
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const e = validatePickup(f);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await requestPickup(f);
      toast.success('Coleta solicitada! Avisaremos assim que for agendada.');
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível pedir a coleta.');
    } finally { setBusy(false); }
  };

  const fromProduct = !!f.registrationId;

  return (
    <Modal
      open={open} onClose={onClose} size="lg" title="Solicitar coleta"
      description="Buscamos o equipamento no seu endereço. Você acompanha cada etapa aqui."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" form="pickup-form" loading={busy}>Solicitar coleta</Button></>}
    >
      <form id="pickup-form" onSubmit={submit} className="space-y-5" noValidate>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Equipamento</legend>
          {products.length > 0 && (
            <Field label="Produto cadastrado" className="sm:col-span-2">
              {(p) => (
                <Select {...p} value={f.registrationId} onChange={(e) => pickProduct(e.target.value)}>
                  <option value="">Outro equipamento (preencher abaixo)</option>
                  {products.map((r) => <option key={r.id} value={r.id}>{r.brand} {r.model} · série {r.serialNumber}</option>)}
                </Select>
              )}
            </Field>
          )}
          <Field label="Modelo" required error={errors.model}>{(p) => <Input {...p} value={f.model} onChange={set('model')} readOnly={fromProduct} placeholder="Ex.: LS 600d Pro" maxLength={80} />}</Field>
          <Field label="Número de série">{(p) => <Input {...p} value={f.serial} onChange={set('serial')} readOnly={fromProduct} className="font-mono" maxLength={40} autoComplete="off" />}</Field>
          <Field label="O que está acontecendo?" required error={errors.problem} className="sm:col-span-2" hint="Descreva o defeito: o que para de funcionar, quando começou.">
            {(p) => <Textarea {...p} value={f.problem} onChange={set('problem')} maxLength={1000} rows={3} />}
          </Field>
          <Field label="Volumes" required error={errors.packages} hint="Caixas/embalagens a coletar.">
            {(p) => <Input {...p} type="number" min={1} max={20} value={f.packages} onChange={(e) => setF((s) => ({ ...s, packages: Number(e.target.value) }))} />}
          </Field>
          <Field label="Data preferida" error={errors.preferred} hint="Opcional. Confirmamos a data final com você.">
            {(p) => <Input {...p} type="date" value={f.preferred} min={todayISO()} max={addDaysISO(60)} onChange={set('preferred')} />}
          </Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-6">
          <legend className="mb-2 text-sm font-semibold">Endereço da coleta</legend>
          <Field label="CEP" required error={errors.zip} className="sm:col-span-2" hint={cepBusy ? 'Buscando endereço…' : undefined}>
            {(p) => <Input {...p} value={formatCep(f.zip)} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000"
              onChange={(e) => { setF((s) => ({ ...s, zip: e.target.value })); void lookupCep(e.target.value); }} />}
          </Field>
          <Field label="Rua / Avenida" required error={errors.street} className="sm:col-span-4">{(p) => <Input {...p} value={f.street} onChange={set('street')} autoComplete="address-line1" />}</Field>
          <Field label="Número" required error={errors.number} className="sm:col-span-2">{(p) => <Input {...p} value={f.number} onChange={set('number')} maxLength={15} />}</Field>
          <Field label="Complemento" className="sm:col-span-4">{(p) => <Input {...p} value={f.complement} onChange={set('complement')} maxLength={60} placeholder="Sala, bloco, referência" />}</Field>
          <Field label="Bairro" required error={errors.neighborhood} className="sm:col-span-2">{(p) => <Input {...p} value={f.neighborhood} onChange={set('neighborhood')} />}</Field>
          <Field label="Cidade" required error={errors.city} className="sm:col-span-3">{(p) => <Input {...p} value={f.city} onChange={set('city')} autoComplete="address-level2" />}</Field>
          <Field label="UF" required error={errors.state} className="sm:col-span-1">{(p) => <Input {...p} value={f.state} onChange={(e) => setF((s) => ({ ...s, state: e.target.value.toUpperCase().slice(0, 2) }))} maxLength={2} autoComplete="address-level1" />}</Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Quem entrega o equipamento</legend>
          <Field label="Nome" required error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={set('name')} autoComplete="name" />}</Field>
          <Field label="Telefone / WhatsApp" required error={errors.phone}>{(p) => <Input {...p} type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" placeholder="(11) 99999-0000" />}</Field>
          <Field label="Observações" error={errors.notes} className="sm:col-span-2" hint="Horário, portaria, quem recebe o motorista…">
            {(p) => <Textarea {...p} value={f.notes} onChange={set('notes')} maxLength={500} rows={2} />}
          </Field>
        </fieldset>
      </form>
    </Modal>
  );
};
