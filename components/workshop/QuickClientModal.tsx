import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { UserPlus } from 'lucide-react';
import { Button, Field, Input, Modal } from '../ui';
import { useApp } from '../../context/AppContext';
import { normalizePhone } from '../../lib/notifications';
import type { Client } from '../../types';

const digits = (s: string) => s.replace(/\D/g, '');

/**
 * Cadastro rápido de cliente dentro de outra tela (ex.: Nova OS): só o essencial para abrir a OS
 * e avisar o cliente. Endereço e demais dados podem ser completados depois em Clientes.
 */
export const QuickClientModal = ({
  open,
  onClose,
  initialText,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  /** O que foi digitado na busca: vira o documento (se parecer CPF/CNPJ) ou o nome. */
  initialText?: string;
  onCreated: (clientId: string) => void;
}) => {
  const { clients, addClient } = useApp();
  const [name, setName] = useState('');
  const [docText, setDocText] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = (initialText ?? '').trim();
    const looksLikeDoc = digits(t).length >= 11 && /^[\d.\-/\s]+$/.test(t);
    setName(looksLikeDoc ? '' : t);
    setDocText(looksLikeDoc ? t : '');
    setPhone(''); setEmail(''); setSaving(false); setTried(false);
  }, [open, initialText]);

  const docDigits = digits(docText);
  const existing: Client | undefined = docDigits ? clients.find((c) => digits(c.document) === docDigits) : undefined;
  const errors = {
    name: name.trim().length < 2 ? 'Informe o nome.' : '',
    document: docDigits.length !== 11 && docDigits.length !== 14 ? 'CPF tem 11 dígitos e CNPJ tem 14.' : '',
    phone: !normalizePhone(phone) ? 'Informe o telefone com DDD (usado no WhatsApp).' : '',
    email: email.trim() && !/\S+@\S+\.\S+/.test(email) ? 'E-mail inválido.' : '',
  };
  const valid = !errors.name && !errors.document && !errors.phone && !errors.email && !existing;

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    e?.stopPropagation(); // não deixa o envio "vazar" para o formulário da Nova OS
    setTried(true);
    if (!valid || saving) return;
    setSaving(true);
    const id = crypto.randomUUID();
    const ok = await addClient({ id, name: name.trim(), document: docText.trim(), email: email.trim(), phone: phone.trim(), address: '' });
    setSaving(false);
    if (ok) { onCreated(id); onClose(); }
  };

  return createPortal(
    <Modal
      open={open}
      onClose={onClose}
      title="Cadastrar cliente"
      description="Só o essencial para abrir a OS. O endereço pode ser completado depois em Clientes."
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          {existing
            ? <Button type="button" icon={<UserPlus size={16} />} onClick={() => { onCreated(existing.id); onClose(); }}>Usar {existing.name.split(' ')[0]}</Button>
            : <Button type="button" icon={<UserPlus size={16} />} onClick={() => save()} loading={saving}>Cadastrar e usar</Button>}
        </>
      }
    >
      <form onSubmit={save} className="space-y-4" noValidate>
        <Field label="Nome completo / Razão social" required error={tried ? errors.name : undefined}>
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="off" />}
        </Field>
        <Field label="CPF / CNPJ" required error={tried ? errors.document : undefined}>
          {(p) => <Input {...p} value={docText} onChange={(e) => setDocText(e.target.value)} inputMode="numeric" autoComplete="off" />}
        </Field>
        {existing && (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-ink" role="alert">
            Este documento já está cadastrado para <strong>{existing.name}</strong>. Use o cadastro existente.
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Telefone / WhatsApp" required error={tried ? errors.phone : undefined}>
            {(p) => <Input {...p} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 90000-0000" autoComplete="off" />}
          </Field>
          <Field label="E-mail" hint="Opcional" error={tried ? errors.email : undefined}>
            {(p) => <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />}
          </Field>
        </div>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>,
    document.body,
  );
};
