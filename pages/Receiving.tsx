import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, PackagePlus, Search, Undo2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, EmptyState, Field, Input, Modal, PageHeader, Skeleton, toast } from '../components/ui';
import { ReceiptForm, newKey, type ReceiptDraft } from '../components/receiving/ReceiptForm';
import { fetchReceipts, matchPart, voidReceipt } from '../lib/receiving';
import { fetchPartRequests } from '../lib/partRequests';
import { formatNcm } from '../lib/ncm';
import { brl } from '../lib/money';
import { can } from '../lib/permissions';
import { fmtDate } from '../lib/warranty';
import type { GoodsReceipt } from '../types';

const VoidModal = ({ receipt, onClose, onDone }: { receipt: GoodsReceipt | null; onClose: () => void; onDone: () => void }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setReason(''); setError(''); }, [receipt]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receipt) return;
    if (reason.trim().length < 3) return setError('Informe o motivo do estorno.');
    setBusy(true); setError('');
    try { await voidReceipt(receipt.id, reason); toast.success('Recebimento estornado: o saldo foi devolvido.'); onDone(); onClose(); }
    catch (err: any) { setError(err?.message || 'Não foi possível estornar.'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={!!receipt} onClose={onClose} size="sm" title="Estornar recebimento" description={receipt ? `${receipt.number} — as quantidades saem do estoque de novo.` : undefined}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" form="void-receipt" variant="danger" loading={busy}>Estornar</Button></>}>
      <form id="void-receipt" onSubmit={submit} className="space-y-3" noValidate>
        <p className="text-sm text-ink-2">Só dá para estornar se o saldo ainda cobrir a entrada (peças já usadas não voltam).</p>
        <Field label="Motivo" required error={error || undefined}>
          {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />}
        </Field>
      </form>
    </Modal>
  );
};

const ReceiptCard = ({ r, canVoid, onVoid }: { r: GoodsReceipt; canVoid: boolean; onVoid: () => void }) => {
  const [open, setOpen] = useState(false);
  const units = r.items.reduce((s, i) => s + i.qty, 0);
  return (
    <Card className={r.voidedAt ? 'opacity-80' : undefined}>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
              <span className="font-mono">{r.number}</span>
              {r.voidedAt && <Badge tone="danger">Estornado</Badge>}
            </p>
            <p className="text-sm text-ink-2">
              {fmtDate(r.receivedOn)}{r.supplier && <> · {r.supplier}</>}{r.invoiceNumber && <> · NF {r.invoiceNumber}</>}
            </p>
            <p className="text-xs text-muted">{r.items.length} item(ns), {units} un · {r.createdByName ?? '—'}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold text-ink">{brl(r.totalCost)}</p>
            <div className="mt-1 flex justify-end gap-1">
              {canVoid && !r.voidedAt && <Button variant="ghost" size="sm" onClick={onVoid} icon={<Undo2 size={14} aria-hidden />}>Estornar</Button>}
              <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)} icon={<ChevronDown size={14} aria-hidden className={open ? 'rotate-180' : ''} />}>Itens</Button>
            </div>
          </div>
        </div>
        {r.voidedAt && <p className="text-sm text-red-700 dark:text-red-300">Estornado por {r.voidedByName ?? '—'}: {r.voidReason}</p>}
        {open && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead className="text-xs uppercase text-muted"><tr><th className="py-1 pr-3">Peça</th><th className="py-1 pr-3">SKU</th><th className="py-1 pr-3 text-right">Qtd</th><th className="py-1 text-right">Custo unit.</th></tr></thead>
              <tbody className="divide-y divide-line/60">
                {r.items.map((i) => (
                  <tr key={i.id}><td className="py-1.5 pr-3 text-ink">{i.partName}</td><td className="py-1.5 pr-3 font-mono text-ink-2">{i.partCode ?? '—'}</td><td className="py-1.5 pr-3 text-right">{i.qty}</td><td className="py-1.5 text-right">{i.unitCost == null ? '—' : brl(i.unitCost)}</td></tr>
                ))}
              </tbody>
            </table>
            {r.notes && <p className="mt-2 text-xs text-muted">Obs.: {r.notes}</p>}
          </div>
        )}
      </CardBody>
    </Card>
  );
};

const Receiving = () => {
  const { user, parts, brands, refreshParts } = useApp();
  const canReceive = can(user, 'stock.receive');
  const canVoid = user?.role === 'admin';
  const [params, setParams] = useSearchParams();
  const [receipts, setReceipts] = useState<GoodsReceipt[] | null>(null);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<{ id: number; data: ReceiptDraft | null } | null>(null);
  const [voiding, setVoiding] = useState<GoodsReceipt | null>(null);

  const load = useCallback(async () => {
    try { setReceipts(await fetchReceipts()); }
    catch (err: any) { toast.error('Não consegui carregar os recebimentos: ' + (err?.message ?? err)); setReceipts([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Vindo de um pedido de peças de garantia recebido: já abre o formulário com as peças do pedido.
  const requestId = params.get('pedido');
  useEffect(() => {
    if (!requestId || !canReceive) return;
    let cancelled = false;
    void (async () => {
      try {
        const req = (await fetchPartRequests()).find((r) => r.id === requestId);
        if (cancelled || !req) return;
        const aputure = brands.find((b) => b.name.toLowerCase() === 'aputure');
        setDraft({
          id: Date.now(),
          data: {
            brandId: aputure?.id,
            header: { supplier: 'Aputure (garantia)', notes: `Pedido de garantia ${req.portalRef ?? ''} · OS ${req.orderId}`.replace('  ', ' ') },
            lines: req.items.map((it) => {
              const hit = it.code ? matchPart(parts, it.code, aputure?.id) : undefined;
              return { key: newKey(), qty: it.qty, supplierName: it.name, supplierCode: it.code, ...(hit ? { partId: hit.id } : { newPart: { name: it.name, code: it.code ?? '', skuManufacturer: it.code, brandId: aputure?.id } }) };
            }),
          },
        });
      } finally {
        if (!cancelled) { const next = new URLSearchParams(params); next.delete('pedido'); setParams(next, { replace: true }); }
      }
    })();
    return () => { cancelled = true; };
    // abre uma única vez por link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId, canReceive]);

  const shown = useMemo(() => {
    const t = query.trim().toLowerCase();
    if (!t) return receipts ?? [];
    return (receipts ?? []).filter((r) => [r.number, r.supplier, r.invoiceNumber, r.invoiceKey, ...r.items.flatMap((i) => [i.partName, i.partCode])]
      .some((v) => (v ?? '').toLowerCase().includes(t)));
  }, [receipts, query]);

  const done = async () => { await Promise.all([load(), refreshParts()]); };

  return (
    <div>
      <PageHeader
        title="Recebimento de mercadoria"
        description="Entrada de peças por nota fiscal. É aqui que o estoque aumenta; as saídas acontecem na bancada, quando o técnico confirma a peça usada."
        actions={canReceive ? <Button onClick={() => setDraft({ id: Date.now(), data: null })} icon={<PackagePlus size={16} aria-hidden />}>Novo recebimento</Button> : undefined}
      />

      <div className="relative mb-4 max-w-md">
        <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input aria-label="Buscar recebimento" className="pl-9" placeholder="Número, fornecedor, nota ou peça…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      {receipts === null ? (
        <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
      ) : shown.length === 0 ? (
        <Card><EmptyState title={query ? 'Nada encontrado' : 'Nenhum recebimento ainda'} description={query ? 'Tente outro termo.' : 'Registre a primeira nota para dar entrada nas peças.'} icon={<PackagePlus size={24} aria-hidden />} /></Card>
      ) : (
        <div className="space-y-3">{shown.map((r) => <ReceiptCard key={r.id} r={r} canVoid={canVoid} onVoid={() => setVoiding(r)} />)}</div>
      )}

      {draft && <ReceiptForm key={draft.id} open onClose={() => setDraft(null)} onDone={done} parts={parts} brands={brands} initial={draft.data} />}
      <VoidModal receipt={voiding} onClose={() => setVoiding(null)} onDone={done} />
    </div>
  );
};

export default Receiving;
