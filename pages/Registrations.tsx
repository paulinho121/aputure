import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Search, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, Modal, PageHeader, Textarea, toast } from '../components/ui';
import { stateTone } from '../components/warranty/CustomerShell';
import {
  addMonths, fetchAllRegistrations, fetchWarrantyBrands, fmtDate, invoiceUrl, normalizeSerial, parseNfeKey, reviewRegistration,
  setBrandWarrantyMonths, STATE_LABEL, warrantyState,
} from '../lib/warranty';
import { can } from '../lib/permissions';
import { cn } from '../lib/cn';
import type { ProductRegistration, RegistrationStatus, WarrantyBrand } from '../types';

type Tab = RegistrationStatus | 'all';
const TABS: { id: Tab; label: string }[] = [
  { id: 'pending', label: 'Pendentes' }, { id: 'approved', label: 'Aprovadas' }, { id: 'rejected', label: 'Recusadas' }, { id: 'all', label: 'Todas' },
];

const ReviewModal = ({
  reg, brands, canReview, onClose, onDone,
}: { reg: ProductRegistration | null; brands: WarrantyBrand[]; canReview: boolean; onClose: () => void; onDone: () => void }) => {
  const [months, setMonths] = useState(12);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const isPdf = !!reg?.invoicePath.toLowerCase().endsWith('.pdf');

  useEffect(() => {
    if (!reg) return;
    setReason(reg.rejectReason ?? '');
    setMonths(reg.warrantyMonths ?? brands.find((b) => b.name === reg.brand)?.months ?? 12);
    setImgUrl(null);
    let cancelled = false;
    invoiceUrl(reg.invoicePath).then((u) => !cancelled && setImgUrl(u)).catch(() => {});
    return () => { cancelled = true; };
  }, [reg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!reg) return <Modal open={false} onClose={onClose} title="Cadastro">{null}</Modal>;
  const nfe = reg.invoiceKey ? parseNfeKey(reg.invoiceKey) : null;
  const end = addMonths(reg.purchaseDate, months);

  const decide = async (approve: boolean) => {
    if (!approve && reason.trim().length < 3) { toast.error('Informe o motivo da recusa (o cliente verá).'); return; }
    setBusy(true);
    try {
      await reviewRegistration(reg.id, approve, approve ? { months } : { reason: reason.trim() });
      toast.success(approve ? 'Garantia aprovada.' : 'Cadastro recusado.');
      onDone(); onClose();
    } catch (err: any) { toast.error(err?.message || 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} size="lg" title={`${reg.brand} ${reg.model}`} description={`Série ${reg.serialNumber} · enviado em ${fmtDate(reg.createdAt.slice(0, 10))}`}
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <dl className="space-y-2 text-sm">
            {([
              ['Cliente', reg.customerName], ['Telefone', reg.customerPhone], ['E-mail', reg.customerEmail], ['CPF/CNPJ', reg.customerDocument],
              ['Data da compra', fmtDate(reg.purchaseDate)], ['Loja', reg.store], ['Nota fiscal nº', reg.invoiceNumber],
              ['Chave da NF-e', reg.invoiceKey], ['Emitente (CNPJ da chave)', nfe?.cnpj], ['Emissão (pela chave)', nfe ? nfe.issueMonth.split('-').reverse().join('/') : undefined],
            ] as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="break-all text-right font-medium text-ink">{v}</dd></div>
            ))}
          </dl>
          {nfe && nfe.issueMonth !== reg.purchaseDate.slice(0, 7) && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Atenção: a chave indica emissão em {nfe.issueMonth.split('-').reverse().join('/')}, diferente da data de compra informada.</p>
          )}
          {reg.reviewedByName && <p className="text-xs text-muted">Última decisão: {STATE_LABEL[warrantyState(reg)]} por {reg.reviewedByName} em {fmtDate(reg.reviewedAt?.slice(0, 10))}{reg.rejectReason ? ` — ${reg.rejectReason}` : ''}.</p>}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-2">Nota fiscal</p>
          <div className="flex min-h-[160px] items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2">
            {!imgUrl ? <p className="p-4 text-sm text-muted">Carregando…</p>
              : isPdf ? <p className="p-4 text-center text-sm text-ink-2">Arquivo PDF — abra para conferir.</p>
              : <img src={imgUrl} alt="Nota fiscal enviada pelo cliente" className="max-h-72 w-full object-contain" />}
          </div>
          {imgUrl && <a href={imgUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"><ExternalLink size={14} aria-hidden /> Abrir em tamanho real</a>}
        </div>
      </div>

      {canReview ? (
        <div className="mt-5 grid gap-4 border-t border-line pt-5 md:grid-cols-2">
          <div className="space-y-3">
            <Field label="Prazo da garantia (meses)" hint={`Termina em ${fmtDate(end)} (contando da data da compra).`}>
              {(p) => <Input {...p} type="number" min={1} max={120} value={months} onChange={(e) => setMonths(Math.max(1, Math.min(120, Number(e.target.value) || 1)))} />}
            </Field>
            <Button onClick={() => decide(true)} loading={busy} className="w-full">{reg.status === 'approved' ? 'Salvar novo prazo' : 'Aprovar garantia'}</Button>
          </div>
          <div className="space-y-3">
            <Field label="Motivo da recusa (o cliente verá)">
              {(p) => <Textarea {...p} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: nota ilegível; número de série não confere" />}
            </Field>
            <Button variant="danger" onClick={() => decide(false)} loading={busy} className="w-full">Recusar cadastro</Button>
          </div>
        </div>
      ) : <p className="mt-5 border-t border-line pt-4 text-sm text-muted">Seu perfil só consulta os cadastros; a aprovação é do administrador e do atendente.</p>}
    </Modal>
  );
};

/** Prazo padrão de cada marca (aplicado como sugestão na aprovação). */
const BrandMonths = ({ brands, onSaved, canEdit }: { brands: WarrantyBrand[]; onSaved: () => void; canEdit: boolean }) => {
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => setVals(Object.fromEntries(brands.map((b) => [b.id, String(b.months)]))), [brands]);
  const save = async (b: WarrantyBrand) => {
    const n = Number(vals[b.id]);
    if (!Number.isInteger(n) || n < 1 || n > 120) { toast.error('Prazo entre 1 e 120 meses.'); return; }
    try { await setBrandWarrantyMonths(b.id, n); toast.success(`Prazo de ${b.name} atualizado.`); onSaved(); }
    catch (err: any) { toast.error(err?.message || 'Não foi possível salvar.'); }
  };
  return (
    <Card>
      <CardHeader title="Prazo padrão por marca" description="Sugerido na aprovação; dá para ajustar caso a caso." />
      <CardBody>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {brands.map((b) => (
            <li key={b.id} className="flex items-end gap-2">
              <Field label={b.name} className="flex-1">{(p) => <Input {...p} type="number" min={1} max={120} value={vals[b.id] ?? ''} disabled={!canEdit} onChange={(e) => setVals((v) => ({ ...v, [b.id]: e.target.value }))} />}</Field>
              {canEdit && <Button size="md" variant="secondary" disabled={vals[b.id] === String(b.months)} onClick={() => save(b)}>Salvar</Button>}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">Valores em meses.</p>
      </CardBody>
    </Card>
  );
};

/** Garantias (equipe): fila de conferência das notas enviadas pelos clientes. */
const Registrations = () => {
  const { user } = useApp();
  const canReview = can(user, 'warranty.review');
  const [items, setItems] = useState<ProductRegistration[] | null>(null);
  const [brands, setBrands] = useState<WarrantyBrand[]>([]);
  const [tab, setTab] = useState<Tab>('pending');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setItems(await fetchAllRegistrations()); } catch { toast.error('Não foi possível carregar os cadastros.'); setItems([]); }
  }, []);
  const loadBrands = useCallback(async () => { try { setBrands(await fetchWarrantyBrands()); } catch { /* sem marcas: prazo manual */ } }, []);
  useEffect(() => { void load(); void loadBrands(); }, [load, loadBrands]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { pending: 0, approved: 0, rejected: 0, all: items?.length ?? 0 };
    items?.forEach((r) => { c[r.status]++; });
    return c;
  }, [items]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const serial = normalizeSerial(q);
    return (items ?? [])
      .filter((r) => tab === 'all' || r.status === tab)
      .filter((r) => !term || [r.customerName, r.model, r.brand, r.invoiceNumber, r.customerPhone, r.customerEmail].some((v) => v?.toLowerCase().includes(term)) || (serial.length >= 3 && r.serialNumber.toUpperCase().replace(/\s+/g, '').includes(serial)))
      // pendentes: mais antigos primeiro (fila); demais: mais recentes primeiro
      .sort((a, b) => (tab === 'pending' ? (a.createdAt > b.createdAt ? 1 : -1) : (a.createdAt < b.createdAt ? 1 : -1)));
  }, [items, tab, q]);

  const open = items?.find((r) => r.id === openId) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader title="Garantias" description="Produtos cadastrados pelos clientes com a nota fiscal. Confira a nota e aprove para ativar a garantia." />

      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div role="tablist" aria-label="Situação" className="inline-flex rounded-lg bg-surface-2 p-1">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                  className={cn('rounded-md px-3 py-1.5 text-sm font-medium transition-colors', tab === t.id ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>
                  {t.label} <span className="tabular-nums text-xs text-muted">({counts[t.id]})</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-[220px] flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <Input aria-label="Buscar cadastros" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por série, cliente, modelo, nota…" />
            </div>
          </div>

          {items === null ? <p className="text-sm text-muted">Carregando…</p> : shown.length === 0 ? (
            <EmptyState icon={<ShieldCheck size={24} aria-hidden />} title={tab === 'pending' ? 'Nada para conferir' : 'Nenhum cadastro encontrado'}
              description={tab === 'pending' ? 'Quando um cliente cadastrar um produto, ele aparece aqui.' : undefined} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted">
                  <tr><th className="pb-2 pr-3 font-semibold">Enviado</th><th className="pb-2 pr-3 font-semibold">Cliente</th><th className="pb-2 pr-3 font-semibold">Produto</th><th className="pb-2 pr-3 font-semibold">Compra</th><th className="pb-2 pr-3 font-semibold">Situação</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {shown.map((r) => {
                    const st = warrantyState(r);
                    return (
                      <tr key={r.id} className="align-middle">
                        <td className="whitespace-nowrap py-3 pr-3 text-ink-2">{fmtDate(r.createdAt.slice(0, 10))}</td>
                        <td className="py-3 pr-3"><p className="font-medium text-ink">{r.customerName}</p><p className="text-xs text-muted">{r.customerPhone}</p></td>
                        <td className="py-3 pr-3"><p className="text-ink">{r.brand} {r.model}</p><p className="font-mono text-xs text-muted">{r.serialNumber}</p></td>
                        <td className="whitespace-nowrap py-3 pr-3 text-ink-2">{fmtDate(r.purchaseDate)}{r.invoiceNumber && <span className="block text-xs text-muted">NF {r.invoiceNumber}</span>}</td>
                        <td className="py-3 pr-3"><Badge tone={stateTone[st]} dot>{STATE_LABEL[st]}</Badge>{r.status === 'approved' && r.warrantyEnd && <span className="mt-0.5 block text-xs text-muted">até {fmtDate(r.warrantyEnd)}</span>}</td>
                        <td className="py-3 text-right"><Button size="sm" variant={r.status === 'pending' ? 'primary' : 'secondary'} onClick={() => setOpenId(r.id)}>{r.status === 'pending' && canReview ? 'Conferir' : 'Abrir'}</Button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {brands.length > 0 && <BrandMonths brands={brands} onSaved={loadBrands} canEdit={canReview} />}
      <ReviewModal reg={open} brands={brands} canReview={canReview} onClose={() => setOpenId(null)} onDone={load} />
    </div>
  );
};

export default Registrations;
