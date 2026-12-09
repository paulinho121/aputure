import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { Button, Field, Input, Modal, Select, toast } from '../ui';
import {
  fetchMyContact, fetchWarrantyBrands, fmtDate, isValidNfeKey, onlyDigits, parseNfeKey, registerProduct, todayISO,
} from '../../lib/warranty';
import type { WarrantyBrand } from '../../types';

type Errors = Partial<Record<'brand' | 'model' | 'serial' | 'date' | 'key' | 'file' | 'name' | 'phone' | 'terms', string>>;

/** Cadastro do produto + nota fiscal pelo cliente. A garantia só vale depois da conferência da equipe. */
export const RegisterProductModal = ({
  open, onClose, userId, onDone,
}: { open: boolean; onClose: () => void; userId: string; onDone: () => void }) => {
  const [brands, setBrands] = useState<WarrantyBrand[]>([]);
  const [f, setF] = useState({ brand: '', model: '', serial: '', date: '', store: '', invoiceNumber: '', key: '', name: '', phone: '', document: '' });
  const [file, setFile] = useState<File | null>(null);
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  useEffect(() => {
    if (!open) return;
    setErrors({}); setFile(null); setTerms(false);
    setF({ brand: '', model: '', serial: '', date: '', store: '', invoiceNumber: '', key: '', name: '', phone: '', document: '' });
    fetchWarrantyBrands().then(setBrands).catch(() => toast.error('Não foi possível carregar as marcas.'));
    fetchMyContact(userId).then((c) => setF((s) => ({ ...s, name: c.name ?? s.name, phone: c.phone ?? s.phone, document: c.document ?? s.document }))).catch(() => {});
  }, [open, userId]);

  const brand = brands.find((b) => b.name === f.brand);
  const nfe = useMemo(() => (f.key ? parseNfeKey(f.key) : null), [f.key]);
  const monthMismatch = nfe && f.date && nfe.issueMonth !== f.date.slice(0, 7);

  // Ao digitar uma chave válida, o nº da nota é preenchido sozinho.
  useEffect(() => { if (nfe && !f.invoiceNumber) setF((s) => ({ ...s, invoiceNumber: nfe.number })); }, [nfe]); // eslint-disable-line react-hooks/exhaustive-deps

  const validate = (): Errors => {
    const e: Errors = {};
    if (!f.brand) e.brand = 'Escolha a marca.';
    if (f.model.trim().length < 2) e.model = 'Informe o modelo.';
    if (f.serial.replace(/\s+/g, '').length < 3) e.serial = 'Informe o número de série.';
    if (!f.date) e.date = 'Informe a data da compra.';
    else if (f.date > todayISO()) e.date = 'A data não pode ser futura.';
    if (f.key && !isValidNfeKey(f.key)) e.key = 'Chave inválida. Confira os 44 números (ou deixe em branco).';
    if (!file) e.file = 'Anexe a foto ou o PDF da nota fiscal.';
    if (f.name.trim().length < 3) e.name = 'Informe seu nome completo.';
    if (onlyDigits(f.phone).length < 10) e.phone = 'Informe o telefone com DDD.';
    if (!terms) e.terms = 'Confirme a declaração para continuar.';
    return e;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await registerProduct(userId, {
        brand: f.brand, model: f.model.trim(), serial: f.serial.trim(), purchaseDate: f.date, store: f.store.trim(),
        invoiceNumber: f.invoiceNumber.trim(), invoiceKey: f.key, invoiceFile: file!,
        name: f.name.trim(), phone: f.phone.trim(), document: f.document.trim(),
      });
      toast.success('Cadastro enviado! A assistência vai conferir a nota fiscal.');
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível enviar o cadastro.');
    } finally { setBusy(false); }
  };

  return (
    <Modal
      open={open} onClose={onClose} size="lg" title="Cadastrar produto"
      description="Preencha com os dados da etiqueta do produto e da nota fiscal."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" form="register-product" loading={busy}>Enviar cadastro</Button></>}
    >
      <form id="register-product" onSubmit={submit} className="space-y-5" noValidate>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Produto</legend>
          <Field label="Marca" required error={errors.brand} hint={brand ? `Garantia padrão: ${brand.months} meses (a equipe confirma ao aprovar).` : undefined}>
            {(p) => <Select {...p} value={f.brand} onChange={set('brand')}><option value="">Selecione…</option>{brands.map((b) => <option key={b.id}>{b.name}</option>)}</Select>}
          </Field>
          <Field label="Modelo" required error={errors.model}>{(p) => <Input {...p} value={f.model} onChange={set('model')} placeholder="Ex.: LS 600d Pro" maxLength={80} />}</Field>
          <Field label="Número de série" required error={errors.serial} hint="Na etiqueta do produto.">{(p) => <Input {...p} value={f.serial} onChange={set('serial')} className="font-mono" maxLength={40} autoComplete="off" />}</Field>
          <Field label="Data da compra" required error={errors.date}>{(p) => <Input {...p} type="date" value={f.date} max={todayISO()} onChange={set('date')} />}</Field>
          <Field label="Loja / revenda" className="sm:col-span-2">{(p) => <Input {...p} value={f.store} onChange={set('store')} maxLength={80} />}</Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Nota fiscal</legend>
          <Field label="Chave de acesso (44 números)" error={errors.key} hint={nfe ? `Chave válida · emitida em ${nfe.issueMonth.split('-').reverse().join('/')}` : 'Opcional — está no DANFE, abaixo do código de barras.'} className="sm:col-span-2">
            {(p) => <Input {...p} value={f.key} onChange={set('key')} inputMode="numeric" className="font-mono" placeholder="0000 0000 0000 …" />}
          </Field>
          {monthMismatch && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 sm:col-span-2">A nota foi emitida em {nfe!.issueMonth.split('-').reverse().join('/')}, mas a data da compra é {fmtDate(f.date)}. Confira as datas.</p>}
          <Field label="Número da nota">{(p) => <Input {...p} value={f.invoiceNumber} onChange={set('invoiceNumber')} maxLength={30} />}</Field>
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-wide text-ink-2">Foto ou PDF da nota<span className="ml-0.5 text-red-600 dark:text-red-400" aria-hidden>*</span></span>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="sr-only" aria-label="Foto ou PDF da nota fiscal" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button type="button" onClick={() => fileRef.current?.click()}
              className="flex h-10 w-full items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface px-3 text-sm text-ink-2 hover:border-brand-500">
              {file ? <FileText size={16} aria-hidden /> : <Upload size={16} aria-hidden />}
              <span className="truncate">{file ? file.name : 'Escolher arquivo'}</span>
            </button>
            {errors.file && <p className="text-xs text-red-600">{errors.file}</p>}
          </div>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Seus dados</legend>
          <Field label="Nome completo" required error={errors.name} className="sm:col-span-2">{(p) => <Input {...p} value={f.name} onChange={set('name')} autoComplete="name" />}</Field>
          <Field label="Telefone / WhatsApp" required error={errors.phone}>{(p) => <Input {...p} type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" placeholder="(11) 99999-0000" />}</Field>
          <Field label="CPF ou CNPJ">{(p) => <Input {...p} value={f.document} onChange={set('document')} inputMode="numeric" maxLength={18} />}</Field>
        </fieldset>

        <div>
          <label className="flex items-start gap-2 text-sm text-ink-2">
            <input type="checkbox" className="mt-0.5" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
            Declaro que os dados e a nota fiscal enviados são verdadeiros. A garantia só passa a valer depois da conferência pela assistência.
          </label>
          {errors.terms && <p className="mt-1 text-xs text-red-600">{errors.terms}</p>}
        </div>
      </form>
    </Modal>
  );
};
