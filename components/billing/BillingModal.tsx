import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, Upload } from 'lucide-react';
import { Button, Field, Input, Modal, Textarea } from '../ui';
import {
  fileToBase64, inspectNfeXml, MAX_XML_FILE_BYTES, sendToBilling, TIPO_LABEL,
  type BillingPayload, type BillingResult, type NfeInspection,
} from '../../lib/billing';
import { brl } from '../../lib/money';
import type { BillingSubmission, Client, ServiceOrder } from '../../types';

const today = () => new Date().toISOString().slice(0, 10);
const brDate = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '—');

interface Line { label: string; result: BillingResult }

/** Envio das notas da OS ao faturamento: NF-e de peças (XML) e/ou NFS-e de serviço (dados da nota). */
export const BillingModal = ({
  open, onClose, order, client, sent, onSent,
}: { open: boolean; onClose: () => void; order: ServiceOrder; client?: Client; sent: BillingSubmission[]; onSent: () => void }) => {
  const [file, setFile] = useState<File | null>(null);
  const [xml, setXml] = useState('');
  const [insp, setInsp] = useState<NfeInspection | null>(null);
  const [fileError, setFileError] = useState('');
  const [withService, setWithService] = useState(false);
  const [svc, setSvc] = useState({ numero: '', data: today(), cliente: '', valor: '' });
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null); setXml(''); setInsp(null); setFileError(''); setErrors([]); setLines([]); setBusy(false);
    const hasService = sent.some((s) => s.tipo === 'nfse_servico');
    setWithService(!hasService && (order.laborCost ?? 0) > 0);
    setSvc({ numero: '', data: today(), cliente: client?.name ?? '', valor: order.laborCost ? String(order.laborCost) : '' });
    setObs(`Manutenção do ${order.model}, ${order.id}`);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickFile = async (f: File | null) => {
    setFile(f); setXml(''); setInsp(null); setFileError('');
    if (!f) return;
    if (f.size > MAX_XML_FILE_BYTES) return setFileError('Arquivo grande demais (máximo de ~2,4 MB).');
    if (!/\.xml$/i.test(f.name) && f.type !== 'text/xml' && f.type !== 'application/xml') return setFileError('Envie o arquivo XML da nota (não o PDF).');
    const text = await f.text();
    setXml(text);
    setInsp(inspectNfeXml(text));
  };

  const already = (key?: string) => !!key && sent.some((s) => s.externalId === `${order.id}-NFE-${key}`);
  const alreadyNfe = already(insp?.key);
  const nfeReady = !!insp && insp.problems.length === 0 && !!xml;

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const problems: string[] = [];
    if (!file && !withService) problems.push('Escolha o que enviar: o XML da NF-e de peças e/ou os dados da NFS-e.');
    if (file && !nfeReady) problems.push('Corrija o XML da NF-e antes de enviar (veja o aviso acima).');
    const valor = Number(svc.valor.replace(',', '.'));
    if (withService) {
      if (!/^\d{1,12}$/.test(svc.numero.trim())) problems.push('NFS-e: informe o número da nota (somente dígitos).');
      if (!svc.data || svc.data > today()) problems.push('NFS-e: data de emissão inválida.');
      if (svc.cliente.trim().length < 2) problems.push('NFS-e: informe o cliente (tomador).');
      if (!svc.valor.trim() || !Number.isFinite(valor) || valor < 0) problems.push('NFS-e: informe o valor do serviço.');
    }
    setErrors(problems);
    if (problems.length) return;

    setBusy(true);
    const out: Line[] = [];
    try {
      const jobs: { label: string; payload: BillingPayload }[] = [];
      if (file) jobs.push({ label: `${TIPO_LABEL.nfe_pecas}${insp?.number ? ` nº ${insp.number}` : ''}`, payload: { orderId: order.id, tipo: 'nfe_pecas', xmlBase64: await fileToBase64(file), observacao: obs.trim() || undefined } });
      if (withService) jobs.push({ label: `${TIPO_LABEL.nfse_servico} nº ${svc.numero.trim()}`, payload: { orderId: order.id, tipo: 'nfse_servico', numero: svc.numero.trim(), dataEmissao: svc.data, cliente: svc.cliente.trim(), valor, observacao: obs.trim() || undefined } });
      for (const j of jobs) out.push({ label: j.label, result: await sendToBilling(j.payload) });
    } catch (err: any) {
      out.push({ label: 'Envio', result: { ok: false, error: err?.message || 'Erro inesperado.' } });
    } finally {
      setLines(out); setBusy(false); onSent();
    }
  };

  const finished = lines.length > 0 && lines.every((l) => l.result.ok);

  return (
    <Modal
      open={open} onClose={onClose} size="lg" title="Enviar para faturamento"
      description={`${order.id} · ${order.model}${client ? ` · ${client.name}` : ''}`}
      footer={finished
        ? <Button onClick={onClose}>Concluir</Button>
        : <><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" form="billing-form" loading={busy}>Enviar ao faturamento</Button></>}
    >
      <form id="billing-form" onSubmit={submit} className="space-y-5" noValidate>
        {lines.length > 0 && (
          <ul className="space-y-2" aria-live="polite" aria-label="Resultado do envio">
            {lines.map((l) => (
              <li key={l.label} role={l.result.ok ? undefined : 'alert'}
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${l.result.ok ? 'border-green-500/40 bg-green-500/10' : 'border-red-500/40 bg-red-500/10'}`}>
                {l.result.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-600" aria-hidden /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden />}
                <div>
                  <p className="font-medium text-ink">{l.label}</p>
                  <p className="text-ink-2">
                    {l.result.ok ? (l.result.duplicado ? 'O faturamento já tinha esta nota. Nada foi duplicado.' : 'Enviada ao faturamento.') : l.result.error}
                    {l.result.ok && l.result.error ? ` ${l.result.error}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {!finished && (
          <>
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">NF-e de peças</legend>
              <p className="text-xs text-muted">Envie o <b>XML completo da NF-e autorizada</b> (arquivo procNFe). O PDF/DANFE não serve: os itens vêm do XML. Deixe em branco se esta OS não teve peças.</p>
              <input ref={fileRef} type="file" accept=".xml,text/xml,application/xml" className="sr-only" aria-label="XML da NF-e de peças" onChange={(e) => void pickFile(e.target.files?.[0] ?? null)} />
              <button type="button" onClick={() => fileRef.current?.click()}
                className="flex h-10 w-full items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface px-3 text-sm text-ink-2 hover:border-brand-500">
                {file ? <FileText size={16} aria-hidden /> : <Upload size={16} aria-hidden />}
                <span className="truncate">{file ? file.name : 'Escolher o XML da NF-e'}</span>
              </button>
              {fileError && <p role="alert" className="text-sm text-red-600">{fileError}</p>}
              {insp && (
                <div className="rounded-lg border border-line bg-surface-2/60 p-3 text-sm">
                  <p className="font-medium text-ink">NF-e nº {insp.number ?? '—'} · emitida em {brDate(insp.issuedOn)}{insp.total != null ? ` · ${brl(insp.total)}` : ''}</p>
                  <p className="text-xs text-muted">{insp.emitter ?? 'Emitente não informado'}{insp.emitterCnpj ? ` · CNPJ ${insp.emitterCnpj}` : ''} · {insp.itemCount} item(ns)</p>
                  {insp.problems.map((p) => <p key={p} role="alert" className="mt-1 flex items-start gap-1.5 text-sm text-red-600"><AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />{p}</p>)}
                  {alreadyNfe && <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">Esta nota já foi enviada nesta OS. Reenviar não duplica nada.</p>}
                  {insp.problems.length === 0 && !alreadyNfe && <p className="mt-1 flex items-center gap-1.5 text-sm text-green-700 dark:text-green-400"><CheckCircle2 size={14} aria-hidden /> Nota autorizada e do emissor correto.</p>}
                </div>
              )}
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">NFS-e de serviço</legend>
              <label className="flex items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={withService} onChange={(e) => setWithService(e.target.checked)} />
                Enviar também a NFS-e do serviço (mão de obra)
              </label>
              {withService && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Número da NFS-e" required hint="Somente dígitos.">{(p) => <Input {...p} value={svc.numero} onChange={(e) => setSvc((s) => ({ ...s, numero: e.target.value.replace(/\D/g, '').slice(0, 12) }))} inputMode="numeric" className="font-mono" />}</Field>
                  <Field label="Data de emissão" required>{(p) => <Input {...p} type="date" max={today()} value={svc.data} onChange={(e) => setSvc((s) => ({ ...s, data: e.target.value }))} />}</Field>
                  <Field label="Cliente (tomador)" required className="sm:col-span-2">{(p) => <Input {...p} value={svc.cliente} onChange={(e) => setSvc((s) => ({ ...s, cliente: e.target.value }))} maxLength={200} />}</Field>
                  <Field label="Valor do serviço (R$)" required hint="Mão de obra da OS já vem preenchida.">{(p) => <Input {...p} inputMode="decimal" value={svc.valor} onChange={(e) => setSvc((s) => ({ ...s, valor: e.target.value }))} />}</Field>
                </div>
              )}
            </fieldset>

            <Field label="Observação" hint="Texto livre que acompanha a nota no faturamento (opcional).">
              {(p) => <Textarea {...p} rows={2} value={obs} onChange={(e) => setObs(e.target.value)} maxLength={1000} />}
            </Field>

            {errors.length > 0 && (
              <ul role="alert" className="space-y-1 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-ink">
                {errors.map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
          </>
        )}
      </form>
    </Modal>
  );
};
