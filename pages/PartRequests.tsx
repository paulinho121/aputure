import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, PackagePlus, PackageSearch, Plus, Search, Trash2, Truck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, EmptyState, Field, Input, Modal, PageHeader, Select, Stat, Textarea, confirmAction, toast } from '../components/ui';
import {
  REQUEST_LABEL, REQUEST_TONE, allResolved, createPartRequest, fetchPartRequests, isLate, isOpenRequest, itemsText,
  updatePartRequest, waitingDays,
} from '../lib/partRequests';
import { fmtDate, todayISO } from '../lib/warranty';
import { cn } from '../lib/cn';
import { OrderStatus, type PartRequest, type PartRequestItem, type PartRequestStatus, type ServiceOrder } from '../types';

type Tab = 'open' | 'received' | 'cancelled' | 'all';
const TABS: { id: Tab; label: string }[] = [{ id: 'open', label: 'Em aberto' }, { id: 'received', label: 'Recebidos' }, { id: 'cancelled', label: 'Cancelados' }, { id: 'all', label: 'Todos' }];
const FLOW: PartRequestStatus[] = ['requested', 'approved', 'shipped', 'received'];

const NewRequestModal = ({ open, onClose, orders, onDone }: { open: boolean; onClose: () => void; orders: ServiceOrder[]; onDone: (orderId: string) => void }) => {
  const [onlyWarranty, setOnlyWarranty] = useState(true);
  const [orderId, setOrderId] = useState('');
  const [items, setItems] = useState<PartRequestItem[]>([{ name: '', code: '', qty: 1 }]);
  const [portalRef, setPortalRef] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (open) { setOnlyWarranty(true); setOrderId(''); setItems([{ name: '', code: '', qty: 1 }]); setPortalRef(''); setNotes(''); setError(''); } }, [open]);

  const choices = useMemo(
    () => orders.filter((o) => o.status !== OrderStatus.DELIVERED && o.status !== OrderStatus.RETURN && (!onlyWarranty || o.serviceType === 'Warranty'))
      .sort((a, b) => (a.id < b.id ? 1 : -1)),
    [orders, onlyWarranty],
  );
  const setItem = (i: number, patch: Partial<PartRequestItem>) => setItems((list) => list.map((it, k) => (k === i ? { ...it, ...patch } : it)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId) return setError('Escolha a OS.');
    const clean = items.filter((i) => i.name.trim());
    if (clean.length === 0) return setError('Informe ao menos uma peça.');
    if (clean.some((i) => !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 999)) return setError('Quantidade de 1 a 999.');
    setBusy(true); setError('');
    try {
      await createPartRequest(orderId, clean, portalRef, notes);
      toast.success('Pedido de peças registrado.');
      onDone(orderId); onClose();
    } catch (err: any) { setError(err?.message || 'Não foi possível registrar.'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title="Novo pedido de peças" description="Registre aqui o pedido feito no portal da Aputure para acompanhar até a chegada."
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button type="submit" form="new-part-request" loading={busy}>Registrar pedido</Button></>}>
      <form id="new-part-request" onSubmit={submit} className="space-y-4" noValidate>
        <Field label="OS" required>
          {(p) => <Select {...p} value={orderId} onChange={(e) => setOrderId(e.target.value)}>
            <option value="">Selecione…</option>
            {choices.map((o) => <option key={o.id} value={o.id}>{o.id} — {o.model} ({o.serialNumber}){o.serviceType === 'Warranty' ? ' · Garantia' : ''}</option>)}
          </Select>}
        </Field>
        <label className="flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={onlyWarranty} onChange={(e) => setOnlyWarranty(e.target.checked)} /> Mostrar só OS de garantia</label>

        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-2">Peças pedidas<span className="ml-0.5 text-red-600 dark:text-red-400" aria-hidden>*</span></legend>
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_8rem_5rem_2.5rem] items-center gap-2">
              <Input aria-label={`Nome da peça ${i + 1}`} placeholder="Nome da peça" value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} maxLength={120} />
              <Input aria-label={`Código da peça ${i + 1}`} placeholder="Código" className="font-mono" value={it.code ?? ''} onChange={(e) => setItem(i, { code: e.target.value })} maxLength={40} />
              <Input aria-label={`Quantidade da peça ${i + 1}`} type="number" min={1} max={999} value={it.qty} onChange={(e) => setItem(i, { qty: Number(e.target.value) })} />
              <Button variant="ghost" size="sm" aria-label={`Remover peça ${i + 1}`} disabled={items.length === 1} onClick={() => setItems((l) => l.filter((_, k) => k !== i))}><Trash2 size={15} /></Button>
            </div>
          ))}
          <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={() => setItems((l) => [...l, { name: '', code: '', qty: 1 }])} disabled={items.length >= 30}>Adicionar peça</Button>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nº do pedido no portal" hint="Opcional — o número que a Aputure deu ao pedido.">{(p) => <Input {...p} value={portalRef} onChange={(e) => setPortalRef(e.target.value)} maxLength={80} />}</Field>
        </div>
        <Field label="Observações">{(p) => <Textarea {...p} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">{error}</p>}
      </form>
    </Modal>
  );
};

const UpdateModal = ({ req, onClose, onSaved }: { req: PartRequest | null; onClose: () => void; onSaved: (r: PartRequest, status: PartRequestStatus) => void }) => {
  const [status, setStatus] = useState<PartRequestStatus>('requested');
  const [portalRef, setPortalRef] = useState('');
  const [tracking, setTracking] = useState('');
  const [carrier, setCarrier] = useState('');
  const [eta, setEta] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!req) return;
    setStatus(req.status); setPortalRef(req.portalRef ?? ''); setTracking(req.trackingCode ?? ''); setCarrier(req.carrier ?? ''); setEta(req.eta ?? ''); setNotes(req.notes ?? '');
  }, [req?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!req) return <Modal open={false} onClose={onClose} title="Pedido">{null}</Modal>;
  const locked = !isOpenRequest(req);
  const options: PartRequestStatus[] = locked ? [req.status] : [...FLOW.slice(FLOW.indexOf(req.status)), 'cancelled'];

  const save = async () => {
    setBusy(true);
    try {
      await updatePartRequest(req.id, { status, portalRef, trackingCode: tracking, carrier, eta, notes });
      toast.success('Pedido atualizado.');
      onSaved(req, status); onClose();
    } catch (err: any) { toast.error(err?.message || 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} size="lg" title={`Pedido da OS ${req.orderId}`} description={itemsText(req.items)}
      footer={<><Button variant="ghost" onClick={onClose}>Fechar</Button>{!locked && <Button onClick={save} loading={busy}>Salvar</Button>}</>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Status">{(p) => <Select {...p} value={status} disabled={locked} onChange={(e) => setStatus(e.target.value as PartRequestStatus)}>{options.map((s) => <option key={s} value={s}>{REQUEST_LABEL[s]}</option>)}</Select>}</Field>
        <Field label="Nº do pedido no portal">{(p) => <Input {...p} value={portalRef} disabled={locked} onChange={(e) => setPortalRef(e.target.value)} maxLength={80} />}</Field>
        <Field label="Código de rastreio">{(p) => <Input {...p} className="font-mono" value={tracking} disabled={locked} onChange={(e) => setTracking(e.target.value)} maxLength={80} />}</Field>
        <Field label="Transportadora">{(p) => <Input {...p} value={carrier} disabled={locked} onChange={(e) => setCarrier(e.target.value)} maxLength={60} />}</Field>
        <Field label="Previsão de chegada">{(p) => <Input {...p} type="date" value={eta} disabled={locked} onChange={(e) => setEta(e.target.value)} />}</Field>
        <Field label="Observações" className="sm:col-span-2">{(p) => <Textarea {...p} rows={2} value={notes} disabled={locked} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-muted sm:grid-cols-4">
        <div><dt>Solicitado</dt><dd className="font-medium text-ink-2">{fmtDate(req.requestedAt.slice(0, 10))}{req.createdByName ? ` · ${req.createdByName}` : ''}</dd></div>
        <div><dt>Aprovado</dt><dd className="font-medium text-ink-2">{fmtDate(req.approvedAt?.slice(0, 10))}</dd></div>
        <div><dt>Enviado</dt><dd className="font-medium text-ink-2">{fmtDate(req.shippedAt?.slice(0, 10))}</dd></div>
        <div><dt>Recebido</dt><dd className="font-medium text-ink-2">{fmtDate(req.receivedAt?.slice(0, 10))}</dd></div>
      </dl>
    </Modal>
  );
};

/** Pedidos de peças de garantia à Aputure, da solicitação até a chegada. */
const PartRequests = () => {
  const { orders, updateOrder } = useApp();
  const [items, setItems] = useState<PartRequest[] | null>(null);
  const [tab, setTab] = useState<Tab>('open');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setItems(await fetchPartRequests()); } catch { toast.error('Não foi possível carregar os pedidos.'); setItems([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const today = todayISO();
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const stats = useMemo(() => {
    const list = items ?? [];
    const open = list.filter(isOpenRequest);
    return { open: open.length, late: open.filter((r) => isLate(r, today)).length, shipped: list.filter((r) => r.status === 'shipped').length };
  }, [items, today]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (items ?? [])
      .filter((r) => (tab === 'all' ? true : tab === 'open' ? isOpenRequest(r) : r.status === tab))
      .filter((r) => !term || [r.orderId, r.portalRef, r.trackingCode, itemsText(r.items), orderById.get(r.orderId)?.model, orderById.get(r.orderId)?.serialNumber].some((v) => v?.toLowerCase().includes(term)))
      .sort((a, b) => Number(isLate(b, today)) - Number(isLate(a, today)) || (a.requestedAt < b.requestedAt ? 1 : -1));
  }, [items, tab, q, orderById, today]);

  /** Depois de criar: se a OS ainda não está "Aguardando Peça", pergunta se quer mover. */
  const afterCreate = async (orderId: string) => {
    await load();
    const o = orderById.get(orderId);
    if (!o || o.status === OrderStatus.WAITING_PARTS || o.status === OrderStatus.COMPLETED || o.status === OrderStatus.DELIVERED) return;
    if (await confirmAction({ title: 'Atualizar a OS?', message: `Mover a OS ${orderId} para "Aguardando Peça"? O cliente passa a ver essa etapa no rastreio.`, confirmLabel: 'Mover a OS' })) {
      if (!(await updateOrder({ ...o, status: OrderStatus.WAITING_PARTS }))) toast.error('Não foi possível mudar o status da OS.');
    }
  };

  /** Quando a última peça chega, oferece levar a OS de volta ao reparo. */
  const afterUpdate = async (before: PartRequest, status: PartRequestStatus) => {
    const list = (items ?? []).map((r) => (r.id === before.id ? { ...r, status } : r)).filter((r) => r.orderId === before.orderId);
    await load();
    const o = orderById.get(before.orderId);
    if (status === 'received' && o?.status === OrderStatus.WAITING_PARTS && allResolved(list)) {
      if (await confirmAction({ title: 'Peças chegaram', message: `Todas as peças da OS ${o.id} chegaram. Mover a OS para "Aguardando Manutenção"? Ela volta para a fila no lugar da aprovação.`, confirmLabel: 'Mover a OS' })) {
        if (!(await updateOrder({ ...o, status: OrderStatus.WAITING_MAINTENANCE }))) toast.error('Não foi possível mudar o status da OS.');
      }
    }
  };

  const open = items?.find((r) => r.id === openId) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader title="Peças de garantia" description="Pedidos de peças feitos à Aputure, do pedido até a chegada na oficina."
        actions={<Button icon={<PackagePlus size={16} />} onClick={() => setCreating(true)}>Novo pedido</Button>} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Em aberto" value={stats.open} icon={<PackageSearch size={20} />} />
        <Stat label="A caminho" value={stats.shipped} icon={<Truck size={20} />} tone="blue" hint="já enviados pela Aputure" />
        <Stat label="Atrasados" value={stats.late} icon={<AlertTriangle size={20} />} tone={stats.late ? 'red' : 'slate'} hint="previsão de chegada vencida" />
      </div>

      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div role="tablist" aria-label="Situação" className="inline-flex rounded-lg bg-surface-2 p-1">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                  className={cn('rounded-md px-3 py-1.5 text-sm font-medium transition-colors', tab === t.id ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>{t.label}</button>
              ))}
            </div>
            <div className="relative min-w-[220px] flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <Input aria-label="Buscar pedidos" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por OS, nº do portal, rastreio, peça…" />
            </div>
          </div>

          {items === null ? <p className="text-sm text-muted">Carregando…</p> : shown.length === 0 ? (
            <EmptyState icon={<PackageSearch size={24} aria-hidden />} title={tab === 'open' ? 'Nenhum pedido em aberto' : 'Nenhum pedido encontrado'}
              description="Registre o pedido feito no portal da Aputure para acompanhar a chegada." action={<Button icon={<PackagePlus size={16} />} onClick={() => setCreating(true)}>Novo pedido</Button>} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted">
                  <tr><th scope="col" className="pb-2 pr-3 font-semibold">OS</th><th scope="col" className="pb-2 pr-3 font-semibold">Peças</th><th scope="col" className="pb-2 pr-3 font-semibold">Status</th><th scope="col" className="pb-2 pr-3 font-semibold">Previsão</th><th scope="col" className="pb-2 pr-3 text-right font-semibold">Espera</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {shown.map((r) => {
                    const o = orderById.get(r.orderId);
                    const late = isLate(r, today);
                    return (
                      <tr key={r.id}>
                        <td className="py-3 pr-3"><p className="font-mono text-xs text-ink">{r.orderId}</p><p className="text-xs text-muted">{o ? `${o.model} · ${o.serialNumber}` : 'OS excluída'}</p>{r.portalRef && <p className="text-xs text-muted">Portal {r.portalRef}</p>}</td>
                        <td className="max-w-xs py-3 pr-3 text-ink-2">{itemsText(r.items)}</td>
                        <td className="py-3 pr-3"><Badge tone={REQUEST_TONE[r.status]} dot>{REQUEST_LABEL[r.status]}</Badge>{r.trackingCode && <p className="mt-0.5 font-mono text-xs text-muted">{r.trackingCode}</p>}</td>
                        <td className="whitespace-nowrap py-3 pr-3 text-ink-2">{fmtDate(r.eta)}{late && <Badge tone="danger" className="ml-1">atrasado</Badge>}</td>
                        <td className="py-3 pr-3 text-right tabular-nums text-ink-2">{waitingDays(r)} d</td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {r.status === 'received' && <Link to={`/receiving?pedido=${r.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/15"><PackagePlus size={14} aria-hidden />Dar entrada</Link>}
                            <Button size="sm" variant={isOpenRequest(r) ? 'primary' : 'secondary'} onClick={() => setOpenId(r.id)}>{isOpenRequest(r) ? 'Atualizar' : 'Ver'}</Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <NewRequestModal open={creating} onClose={() => setCreating(false)} orders={orders} onDone={afterCreate} />
      <UpdateModal req={open} onClose={() => setOpenId(null)} onSaved={afterUpdate} />
    </div>
  );
};

export default PartRequests;
