import { useMemo, useRef, useState } from 'react';
import { FileUp, Trash2 } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, Select, Textarea, toast } from '../ui';
import { PartPicker } from './PartPicker';
import { formatNcm, ncmError } from '../../lib/ncm';
import { parseNfe, NfeError } from '../../lib/nfe';
import { brl } from '../../lib/money';
import { lineTotal, matchPart, receiptTotal, receiveGoods, validateReceipt, type ReceiptHeader, type ReceiptLine } from '../../lib/receiving';
import type { Brand, Part } from '../../types';

export interface ReceiptDraft { header: Partial<ReceiptHeader>; lines: ReceiptLine[]; brandId?: string }

const today = () => new Date().toISOString().slice(0, 10);
let seq = 0;
export const newKey = () => `l${Date.now()}-${seq++}`;

/** Monta o rascunho a partir do XML da NF-e: casa cada item com a peça do estoque (SKU do fabricante ou interno). */
export const draftFromNfe = (xml: string, parts: Part[], brandId?: string): ReceiptDraft => {
  const nfe = parseNfe(xml);
  const lines: ReceiptLine[] = nfe.items.map((it) => {
    const hit = matchPart(parts, it.supplierCode, brandId);
    return {
      key: newKey(), qty: it.qty, unitCost: it.unitCost || undefined, supplierCode: it.supplierCode, supplierName: it.name,
      ...(hit ? { partId: hit.id } : { newPart: { name: it.name, code: it.supplierCode, skuManufacturer: it.supplierCode, ncm: it.ncm, brandId } }),
    };
  });
  return {
    brandId,
    header: { supplier: nfe.supplier, invoiceNumber: nfe.number, invoiceKey: nfe.key, receivedOn: nfe.issuedOn && nfe.issuedOn <= today() ? nfe.issuedOn : today() },
    lines,
  };
};

export const ReceiptForm = ({ open, onClose, onDone, parts, brands, initial }: {
  open: boolean; onClose: () => void; onDone: () => void; parts: Part[]; brands: Brand[]; initial?: ReceiptDraft | null;
}) => {
  const [header, setHeader] = useState<ReceiptHeader>({ receivedOn: today(), ...initial?.header });
  const [lines, setLines] = useState<ReceiptLine[]>(initial?.lines ?? []);
  const [brandId, setBrandId] = useState(initial?.brandId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const total = useMemo(() => receiptTotal(lines), [lines]);
  const partOf = (id?: string) => parts.find((p) => p.id === id);
  const setLine = (key: string, patch: Partial<ReceiptLine>) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const setNew = (key: string, patch: Partial<NonNullable<ReceiptLine['newPart']>>) =>
    setLines((l) => l.map((x) => (x.key === key && x.newPart ? { ...x, newPart: { ...x.newPart, ...patch } } : x)));
  const hasNew = lines.some((l) => l.newPart);
  const brandName = brands.find((b) => b.id === brandId)?.name;

  const addExisting = (p: Part) => setLines((l) => {
    const same = l.find((x) => x.partId === p.id);
    return same ? l.map((x) => (x.key === same.key ? { ...x, qty: x.qty + 1 } : x)) : [...l, { key: newKey(), partId: p.id, qty: 1 }];
  });
  const addNew = (name: string) => setLines((l) => [...l, { key: newKey(), qty: 1, newPart: { name, code: '', brandId: brandId || undefined, manufacturer: brandName } }]);

  const importXml = async (f: File) => {
    try {
      const d = draftFromNfe(await f.text(), parts, brandId || undefined);
      setHeader((h) => ({ ...h, ...d.header, notes: h.notes }));
      setLines(d.lines);
      const novas = d.lines.filter((l) => l.newPart).length;
      toast.success(`${d.lines.length} item(ns) lido(s) da nota${novas ? ` — ${novas} ainda não cadastrado(s)` : ''}.`);
    } catch (err) {
      toast.error(err instanceof NfeError ? err.message : 'Não consegui ler este arquivo.');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = lines.map((l) => (l.newPart ? { ...l, newPart: { ...l.newPart, brandId: brandId || l.newPart.brandId, manufacturer: brandName ?? l.newPart.manufacturer } } : l));
    const problem = validateReceipt(header, payload, today());
    if (problem) return setError(problem);
    setBusy(true); setError('');
    try {
      await receiveGoods(header, payload);
      toast.success('Entrada registrada: o estoque já foi atualizado.');
      onDone(); onClose();
    } catch (err: any) { setError(err?.message || 'Não foi possível registrar o recebimento.'); }
    finally { setBusy(false); }
  };

  return (
    <Modal
      open={open} onClose={onClose} size="xl" title="Recebimento de mercadoria"
      description="Registre a nota fiscal e as peças recebidas. Ao confirmar, o saldo de cada peça aumenta."
      footer={<>
        <span className="mr-auto self-center text-sm text-ink-2">Total da nota: <strong className="text-ink">{brl(total)}</strong></span>
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form="receipt-form" loading={busy} disabled={lines.length === 0}>Confirmar entrada</Button>
      </>}
    >
      <form id="receipt-form" onSubmit={submit} className="space-y-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Fornecedor / origem" className="lg:col-span-2">
            {(p) => <Input {...p} value={header.supplier ?? ''} onChange={(e) => setHeader({ ...header, supplier: e.target.value })} placeholder="Ex.: Aputure, Astera, fornecedor local" maxLength={120} />}
          </Field>
          <Field label="Nº da nota fiscal">
            {(p) => <Input {...p} value={header.invoiceNumber ?? ''} onChange={(e) => setHeader({ ...header, invoiceNumber: e.target.value })} maxLength={30} />}
          </Field>
          <Field label="Data de recebimento" required>
            {(p) => <Input {...p} type="date" max={today()} value={header.receivedOn} onChange={(e) => setHeader({ ...header, receivedOn: e.target.value })} />}
          </Field>
          <Field label="Chave da NF-e" hint="44 números (opcional). Evita lançar a mesma nota duas vezes." className="sm:col-span-2 lg:col-span-3">
            {(p) => <Input {...p} inputMode="numeric" className="font-mono" value={header.invoiceKey ?? ''} onChange={(e) => setHeader({ ...header, invoiceKey: e.target.value.replace(/\D/g, '').slice(0, 44) })} />}
          </Field>
          <Field label="Marca das peças novas" hint="Usada ao cadastrar peças novas desta nota.">
            {(p) => <Select {...p} value={brandId} onChange={(e) => setBrandId(e.target.value)}>
              <option value="">Sem marca</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>}
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[260px] flex-1"><PartPicker parts={parts} onPick={addExisting} onNew={addNew} /></div>
          <input ref={file} type="file" accept=".xml,text/xml" className="sr-only" aria-label="Arquivo XML da NF-e" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importXml(f); e.target.value = ''; }} />
          <Button variant="secondary" onClick={() => file.current?.click()} icon={<FileUp size={16} aria-hidden />}>Importar XML da NF-e</Button>
        </div>
        {hasNew && !brandId && <p className="text-xs text-amber-800 dark:text-amber-300">Há peças novas: escolha a marca acima para cadastrá-las já vinculadas.</p>}

        {lines.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-muted">Busque uma peça ou importe o XML da nota para começar.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {lines.map((l, i) => {
              const part = partOf(l.partId);
              const ncmProblem = l.newPart ? ncmError(l.newPart.ncm) : null;
              return (
                <li key={l.key} className="grid gap-3 p-3 lg:grid-cols-[1fr_auto]">
                  <div className="min-w-0 space-y-2">
                    {part ? (
                      <div>
                        <p className="truncate font-medium text-ink">{part.name}</p>
                        <p className="text-xs text-muted">
                          <span className="font-mono">{part.code}</span>{part.skuManufacturer && <> · fab. <span className="font-mono">{part.skuManufacturer}</span></>}
                          {part.ncm && <> · NCM {formatNcm(part.ncm)}</>} · saldo atual {part.quantity}
                        </p>
                      </div>
                    ) : l.newPart ? (
                      <div className="space-y-2">
                        <Badge tone="info">Peça nova — será cadastrada</Badge>
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                          <Input aria-label={`Nome do item ${i + 1}`} placeholder="Nome" value={l.newPart.name} onChange={(e) => setNew(l.key, { name: e.target.value })} className="lg:col-span-2" />
                          <Input aria-label={`SKU interno do item ${i + 1}`} placeholder="SKU interno *" value={l.newPart.code} onChange={(e) => setNew(l.key, { code: e.target.value })} className="font-mono" />
                          <Input aria-label={`SKU do fabricante do item ${i + 1}`} placeholder="SKU do fabricante" value={l.newPart.skuManufacturer ?? ''} onChange={(e) => setNew(l.key, { skuManufacturer: e.target.value })} className="font-mono" />
                          <Input aria-label={`NCM do item ${i + 1}`} placeholder="NCM 0000.00.00" inputMode="numeric" maxLength={10} invalid={!!ncmProblem} value={formatNcm(l.newPart.ncm)} onChange={(e) => setNew(l.key, { ncm: e.target.value })} className="font-mono" />
                        </div>
                        {ncmProblem && <p className="text-xs text-red-600">{ncmProblem}</p>}
                      </div>
                    ) : null}
                    {l.supplierName && <p className="truncate text-xs text-muted">Na nota: {l.supplierCode} — {l.supplierName}</p>}
                  </div>
                  <div className="flex flex-wrap items-end gap-2 lg:justify-end">
                    <label className="w-20 text-xs font-semibold uppercase tracking-wide text-ink-2">Qtd
                      <Input type="number" min={1} step={1} className="mt-1" value={l.qty} onChange={(e) => setLine(l.key, { qty: parseInt(e.target.value, 10) || 0 })} />
                    </label>
                    <label className="w-32 text-xs font-semibold uppercase tracking-wide text-ink-2">Custo unit. (R$)
                      <Input type="number" min={0} step="0.01" className="mt-1" value={l.unitCost ?? ''} onChange={(e) => setLine(l.key, { unitCost: e.target.value === '' ? undefined : parseFloat(e.target.value) })} />
                    </label>
                    <p className="w-24 pb-2 text-right text-sm font-semibold text-ink">{brl(lineTotal(l))}</p>
                    <Button variant="ghost" size="sm" aria-label={`Remover item ${i + 1}`} onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} icon={<Trash2 size={14} aria-hidden />} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <Field label="Observações">
          {(p) => <Textarea {...p} rows={2} value={header.notes ?? ''} onChange={(e) => setHeader({ ...header, notes: e.target.value })} maxLength={500} />}
        </Field>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">{error}</p>}
      </form>
    </Modal>
  );
};
