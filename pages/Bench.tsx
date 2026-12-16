import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, Check, ChevronLeft, ClipboardCheck, EyeOff, History, ListChecks, MessageSquare, Plus, Send, Settings2, Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { OrderStatus, REPAIR_PHASES, type RepairPhoto, type RepairStep, type RepairTemplate, type ServiceOrder } from '../types';
import {
  Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, PageHeader, Select, StatusBadge, Textarea, confirmAction, toast,
} from '../components/ui';
import { OrderTimeline } from '../components/workshop/OrderTimeline';
import { LockedOrderBanner } from '../components/workshop/LockedOrderBanner';
import { BillingReturnBadge, BillingReturnBanner } from '../components/billing/BillingReturnBanner';
import { SlaBadge } from '../components/sla/SlaBadge';
import { isOrderLocked } from '../lib/orderLock';
import { NotifyClient } from '../components/workshop/NotifyClient';
import { BillingPanel } from '../components/billing/BillingPanel';
import { TemplatesModal } from '../components/workshop/TemplatesModal';
import { WorkTimer } from '../components/workshop/WorkTimer';
import { PhotoGallery, StepPhotoButton, usePhotoUpload } from '../components/workshop/PhotoGallery';
import { fetchPhotos } from '../lib/photos';
import { OrderPhotoPanel } from '../components/photos/OrderPhotos';
import { can } from '../lib/permissions';
import {
  addStep, applyTemplate, deleteStep, fetchSteps, fetchTemplates, groupByPhase, setStepDone, stepsProgress, updateStep,
} from '../lib/workshop';
import { pendingSummary } from '../lib/stock';
import { maintenanceQueue, queuePositions } from '../lib/status';
import { PartsUsage } from '../components/workshop/PartsUsage';
import { cn } from '../lib/cn';
import { nextAction } from '../lib/orderFlow';
import { useIsDesktop } from '../lib/useMediaQuery';

const OPEN: OrderStatus[] = [OrderStatus.PENDING, OrderStatus.DIAGNOSING, OrderStatus.WAITING_APPROVAL, OrderStatus.WAITING_PARTS, OrderStatus.IN_REPAIR];
/** Aprovados esperando o técnico: aparecem na aba "Fila", na ordem de aprovação. */
const QUEUE: OrderStatus[] = [OrderStatus.WAITING_MAINTENANCE];
const READY: OrderStatus[] = [OrderStatus.COMPLETED];
/** Depois destas mudanças vale avisar o cliente na hora. */
const NOTIFY_AFTER: OrderStatus[] = [OrderStatus.WAITING_APPROVAL, OrderStatus.WAITING_MAINTENANCE, OrderStatus.WAITING_PARTS, OrderStatus.COMPLETED];

const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
const fmtTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

const ProgressBar = ({ percent, className }: { percent: number; className?: string }) => (
  <div
    role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
    className={cn('h-2 overflow-hidden rounded-full bg-surface-2', className)}
  >
    <div className={cn('h-full rounded-full transition-all', percent === 100 ? 'bg-green-500' : 'bg-brand-500')} style={{ width: `${percent}%` }} />
  </div>
);

// ---------------------------------------------------------------------------
// Uma etapa do roteiro
// ---------------------------------------------------------------------------
const StepRow = ({
  step, onToggle, onPatch, onRemove, readOnly, photoCount, photoBusy, onPhoto,
}: {
  step: RepairStep;
  onToggle: () => void;
  onPatch: (patch: Parameters<typeof updateStep>[1]) => void;
  onRemove: () => void;
  readOnly: boolean;
  photoCount: number;
  photoBusy: boolean;
  onPhoto: (files: FileList | null) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(step.note ?? '');
  useEffect(() => setNote(step.note ?? ''), [step.note]);

  return (
    <li className="rounded-lg border border-transparent hover:border-line">
      <div className="flex items-start gap-3 px-2 py-2.5">
        <button
          type="button" role="checkbox" aria-checked={step.done} onClick={onToggle} disabled={readOnly}
          aria-label={`${step.done ? 'Reabrir' : 'Concluir'}: ${step.title}`}
          className={cn(
            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
            step.done ? 'border-green-500 bg-green-500 text-white' : 'border-line-strong bg-surface text-transparent hover:border-brand-500 hover:text-brand-500',
            readOnly && 'cursor-default opacity-80 hover:border-line-strong hover:text-transparent',
          )}
        >
          <Check size={16} strokeWidth={3} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <p className={cn('text-sm font-medium', step.done ? 'text-muted line-through' : 'text-ink')}>
            {step.title}
            {!step.required && <Badge className="ml-2 align-middle">opcional</Badge>}
            {!step.visibleToClient && <EyeOff size={13} className="ml-2 inline align-middle text-muted" aria-label="Oculta para o cliente" />}
          </p>
          {step.hint && !step.done && <p className="mt-0.5 text-xs text-muted">{step.hint}</p>}
          {step.done && step.doneAt && (
            <p className="mt-0.5 text-xs text-muted">Concluída {fmtTime(step.doneAt)}{step.doneByName ? ` por ${step.doneByName}` : ''}</p>
          )}
          {step.note && !open && <p className="mt-1 line-clamp-2 text-xs text-amber-700">Nota: {step.note}</p>}
          {photoCount > 0 && <p className="mt-1 text-xs text-muted">{photoCount} foto(s) anexada(s)</p>}
        </div>
        {!readOnly && <StepPhotoButton stepTitle={step.title} busy={photoBusy} onPick={onPhoto} />}
        <button
          type="button" onClick={() => setOpen(!open)} aria-expanded={open}
          aria-label={`Detalhes da etapa: ${step.title}`}
          className={cn('rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink', (open || step.note) && 'text-amber-700')}
        >
          <MessageSquare size={16} aria-hidden />
        </button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-line bg-surface-2/50 px-3 py-3">
          <Field label="Nota interna (o cliente não vê)">
            {(p) => (
              <Textarea
                {...p} rows={2} value={note} readOnly={readOnly} onChange={(e) => setNote(e.target.value)}
                onBlur={() => { if (note !== (step.note ?? '')) onPatch({ note }); }}
                placeholder="Medições, observações, o que foi trocado…"
              />
            )}
          </Field>
          {!readOnly && <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={step.required} onChange={(e) => onPatch({ required: e.target.checked })} />
              Obrigatória para finalizar
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={step.visibleToClient} onChange={(e) => onPatch({ visibleToClient: e.target.checked })} />
              Visível ao cliente
            </label>
            <button type="button" onClick={onRemove} className="ml-auto text-xs font-semibold text-red-600 hover:underline">Remover etapa</button>
          </div>}
        </div>
      )}
    </li>
  );
};

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------
const Bench = () => {
  const { user, orders, clients, parts, settings, updateOrder, confirmPartUsage, confirmAllPartUsage, unconfirmPartUsage, orderSla } = useApp();
  const [params, setParams] = useSearchParams();

  const [tab, setTab] = useState<'open' | 'queue' | 'ready'>('open');
  const [stepsByOrder, setStepsByOrder] = useState<Record<string, RepairStep[]>>({});
  const [stepsLoaded, setStepsLoaded] = useState(false);
  const [templates, setTemplates] = useState<RepairTemplate[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [showApply, setShowApply] = useState(false);
  const [applying, setApplying] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [timelineKey, setTimelineKey] = useState(0);
  const [photos, setPhotos] = useState<RepairPhoto[]>([]);
  const [showTimeline, setShowTimeline] = useState(false);
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);
  const [newPhase, setNewPhase] = useState<string>(REPAIR_PHASES[1]);
  const [newTitle, setNewTitle] = useState('');

  const activeOrders = useMemo(
    () => orders.filter((o) => [...OPEN, ...QUEUE, ...READY].includes(o.status)).sort((a, b) => a.entryDate.localeCompare(b.entryDate)),
    [orders],
  );
  const queue = useMemo(() => maintenanceQueue(orders), [orders]);
  const positions = useMemo(() => queuePositions(orders), [orders]);
  const list = tab === 'queue' ? queue : activeOrders.filter((o) => (tab === 'open' ? OPEN : READY).includes(o.status));

  const selectedId = params.get('os');
  const order = selectedId ? orders.find((o) => o.id === selectedId) : undefined;
  // OS entregue é somente leitura: sem cronômetro, etapas, fotos, peças, laudo nem avanço de status.
  const locked = isOrderLocked(order);
  const canWork = can(user, 'bench.work') && !locked;
  const client = order ? clients.find((c) => c.id === order.clientId) : undefined;
  const steps = (order && stepsByOrder[order.id]) || [];
  const progress = stepsProgress(steps);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('os', id); else next.delete('os');
    setParams(next, { replace: true });
  };

  // Em tela larga a lista fica ao lado do detalhe: já abre a primeira OS, em vez de um painel vazio "Selecione…".
  // No celular a lista continua sendo a tela inicial (escolher uma OS troca a tela).
  const isDesktop = useIsDesktop();
  const firstId = list[0]?.id;
  useEffect(() => {
    if (isDesktop && !selectedId && firstId) select(firstId);
  }, [isDesktop, selectedId, firstId]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeTab = (key: 'open' | 'queue' | 'ready') => {
    setTab(key);
    if (!isDesktop) return;
    const next = key === 'queue' ? queue : activeOrders.filter((o) => (key === 'open' ? OPEN : READY).includes(o.status));
    if (!order || !next.some((o) => o.id === order.id)) select(next[0]?.id ?? null);
  };

  // ----- carga -----
  const idsKey = activeOrders.map((o) => o.id).join(',');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all = await fetchSteps(activeOrders.map((o) => o.id));
        if (cancelled) return;
        const grouped: Record<string, RepairStep[]> = {};
        all.forEach((s) => (grouped[s.orderId] ??= []).push(s));
        setStepsByOrder(grouped);
      } catch (err: any) {
        if (!cancelled) toast.error('Não foi possível carregar as etapas: ' + (err?.message || err));
      } finally {
        if (!cancelled) setStepsLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadTemplates = useCallback(async () => {
    try {
      const t = await fetchTemplates();
      setTemplates(t);
      setTemplateId((cur) => (t.some((x) => x.id === cur) ? cur : t[0]?.id ?? ''));
    } catch (err: any) {
      toast.error('Não foi possível carregar os roteiros: ' + (err?.message || err));
    }
  }, []);
  useEffect(() => { void loadTemplates(); }, [loadTemplates]);

  useEffect(() => { setReport(order?.technicalReport ?? ''); setShowApply(false); setShowTimeline(false); }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const reloadPhotos = useCallback(async () => {
    if (!order) { setPhotos([]); return; }
    try { setPhotos(await fetchPhotos(order.id)); } catch (err) { console.error('Falha ao carregar as fotos:', err); }
    setTimelineKey((k) => k + 1);
  }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPhotos([]); void reloadPhotos(); }, [reloadPhotos]);
  const stepPhoto = usePhotoUpload(order?.id ?? '', photos.length, reloadPhotos);

  const reloadSteps = async (id: string) => {
    const fresh = await fetchSteps([id]);
    setStepsByOrder((prev) => ({ ...prev, [id]: fresh }));
  };

  // ----- ações nas etapas -----
  const toggle = async (step: RepairStep) => {
    if (!order) return;
    const flip = (done: boolean) =>
      setStepsByOrder((prev) => ({ ...prev, [order.id]: (prev[order.id] ?? []).map((s) => (s.id === step.id ? { ...s, done } : s)) }));
    flip(!step.done); // otimista: o toque responde na hora
    try {
      await setStepDone(step.id, !step.done);
      await reloadSteps(order.id);
      setTimelineKey((k) => k + 1);
    } catch (err: any) {
      flip(step.done);
      toast.error('Não foi possível salvar a etapa: ' + (err?.message || err));
    }
  };

  const patchStep = async (step: RepairStep, patch: Parameters<typeof updateStep>[1]) => {
    if (!order) return;
    try { await updateStep(step.id, patch); await reloadSteps(order.id); } catch (err: any) { toast.error('Erro ao salvar: ' + (err?.message || err)); }
  };

  const removeStep = async (step: RepairStep) => {
    if (!order) return;
    if (!(await confirmAction({ title: 'Remover etapa', message: `Remover "${step.title}" desta OS?`, danger: true, confirmLabel: 'Remover' }))) return;
    try { await deleteStep(step.id); await reloadSteps(order.id); } catch (err: any) { toast.error('Erro ao remover: ' + (err?.message || err)); }
  };

  const addCustom = async () => {
    if (!order || !newTitle.trim()) return;
    try {
      await addStep(order.id, newPhase, newTitle.trim(), Math.max(0, ...steps.map((s) => s.position)) + 1);
      setNewTitle('');
      await reloadSteps(order.id);
    } catch (err: any) { toast.error('Erro ao adicionar a etapa: ' + (err?.message || err)); }
  };

  const apply = async () => {
    if (!order || !templateId) return;
    const replace = steps.length > 0;
    if (replace && !(await confirmAction({
      title: 'Trocar roteiro',
      message: `Esta OS já tem ${steps.length} etapas (${progress.done} concluídas). Trocar o roteiro apaga todas elas e o progresso.`,
      danger: true, confirmLabel: 'Trocar roteiro',
    }))) return;
    setApplying(true);
    try {
      await applyTemplate(order.id, templateId, replace);
      await reloadSteps(order.id);
      setTimelineKey((k) => k + 1);
      setShowApply(false);
    } catch (err: any) {
      toast.error('Não foi possível aplicar o roteiro: ' + (err?.message || err));
    } finally { setApplying(false); }
  };

  // ----- ações na OS -----
  const move = async (to: OrderStatus) => {
    if (!order) return;
    // Começar o reparo de quem não é o primeiro da fila: avisa, mas deixa decidir.
    const myPos = positions.get(order.id);
    if (to === OrderStatus.IN_REPAIR && order.status === OrderStatus.WAITING_MAINTENANCE && myPos && myPos > 1) {
      const first = queue[0];
      if (!(await confirmAction({
        title: 'Fora da ordem da fila',
        message: `A ${first.id} (${first.model}) foi aprovada antes e é a primeira da fila. Iniciar o reparo desta mesmo assim?`,
        confirmLabel: 'Iniciar mesmo assim',
      }))) return;
    }
    if (to === OrderStatus.COMPLETED && progress.total > 0 && !progress.canFinish) {
      toast.error(`Faltam ${progress.requiredPending} etapa(s) obrigatória(s) para finalizar.`);
      return;
    }
    if (to === OrderStatus.COMPLETED) {
      const missing = pendingSummary(order, parts);
      if (missing) {
        toast.error(`Confirme o uso das peças antes de concluir: ${missing}.`);
        return;
      }
    }
    setBusy(true);
    const ok = await updateOrder({ ...order, status: to });
    setBusy(false);
    if (ok) {
      setTimelineKey((k) => k + 1);
      if (NOTIFY_AFTER.includes(to)) setNotifyOpen(true);
    }
  };

  const saveReport = async () => {
    if (!order) return;
    setBusy(true);
    const ok = await updateOrder({ ...order, technicalReport: report });
    setBusy(false);
    if (ok) { toast.success('Laudo salvo.'); setTimelineKey((k) => k + 1); }
  };

  const groups = groupByPhase(steps);
  const action = order ? nextAction(order.status) : null;
  const blockedFinish = !!order && order.status === OrderStatus.IN_REPAIR && progress.total > 0 && !progress.canFinish;

  return (
    <div>
      <PageHeader
        title="Bancada do técnico"
        description="Passo a passo de cada conserto, com checklist, histórico e aviso ao cliente."
        actions={<Button variant="secondary" icon={<Settings2 size={16} />} onClick={() => setTemplatesOpen(true)}>Roteiros</Button>}
      />

      <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* ------- Fila ------- */}
        <section className={cn(order && 'hidden lg:block')} aria-label="Fila da bancada">
          <div className="mb-3 inline-flex rounded-lg border border-line bg-surface p-0.5" role="tablist">
            {([['open', `Em andamento (${activeOrders.filter((o) => OPEN.includes(o.status)).length})`], ['queue', `Fila (${queue.length})`], ['ready', `Prontas (${activeOrders.filter((o) => READY.includes(o.status)).length})`]] as const).map(([key, label]) => (
              <button
                key={key} role="tab" aria-selected={tab === key} onClick={() => changeTab(key)}
                className={cn('rounded-md px-3 py-1.5 text-sm font-medium', tab === key ? 'bg-brand-600 text-white shadow-sm' : 'text-ink-2 hover:text-ink')}
              >{label}</button>
            ))}
          </div>

          {list.length === 0 ? (
            <Card><EmptyState title={tab === 'open' ? 'Bancada livre' : tab === 'queue' ? 'Fila vazia' : 'Nenhum equipamento pronto'} description={tab === 'open' ? 'Nenhuma OS em andamento no momento.' : tab === 'queue' ? 'Os orçamentos aprovados entram aqui, na ordem de aprovação.' : 'Equipamentos prontos aguardando entrega aparecem aqui.'} icon={<ClipboardCheck size={24} aria-hidden />} /></Card>
          ) : (
            <ul className="space-y-2">
              {list.map((o) => {
                const p = stepsProgress(stepsByOrder[o.id] ?? []);
                const c = clients.find((x) => x.id === o.clientId);
                const days = daysSince(o.entryDate);
                return (
                  <li key={o.id}>
                    <button
                      onClick={() => select(o.id)} aria-current={o.id === selectedId}
                      className={cn('w-full rounded-xl border bg-surface p-3 text-left shadow-card transition-colors hover:border-brand-400', o.id === selectedId ? 'border-brand-500 ring-1 ring-brand-500' : 'border-line')}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-xs text-muted">{o.id}</p>
                          <p className="truncate text-sm font-semibold text-ink">{o.model}</p>
                          <p className="truncate text-xs text-muted">{c?.name ?? 'Cliente não informado'}</p>
                        </div>
                        {positions.has(o.id)
                          ? <span className="shrink-0 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold tabular-nums text-sky-800" title="Posição na fila de manutenção (ordem de aprovação)">{positions.get(o.id)}º na fila</span>
                          : <StatusBadge status={o.status} />}
                      </div>
                      <BillingReturnBadge orderId={o.id} className="mt-2" />
                      <SlaBadge sla={orderSla[o.id]} className="mt-2 block" />
                      {positions.has(o.id) && o.approvedAt && <p className="mt-1 text-xs text-muted">Aprovado em {fmtTime(o.approvedAt)}</p>}
                      <div className="mt-3 flex items-center gap-2">
                        {p.total > 0 ? <ProgressBar percent={p.percent} className="flex-1" /> : <span className="flex-1 text-xs text-amber-700">{stepsLoaded ? 'Sem roteiro aplicado' : '…'}</span>}
                        {p.total > 0 && <span className="text-xs tabular-nums text-muted">{p.done}/{p.total}</span>}
                        <span className={cn('text-xs tabular-nums', days > 15 ? 'font-semibold text-red-600' : 'text-muted')}>{days}d</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* ------- Detalhe ------- */}
        <section className={cn(!order && 'hidden lg:block')} aria-label="Detalhes do conserto">
          {!order ? (
            <Card><EmptyState title="Selecione um equipamento" description="Escolha uma OS na fila para ver o passo a passo do conserto." icon={<Wrench size={24} aria-hidden />} /></Card>
          ) : (
            <div className="space-y-4">
              <Card>
                <CardBody>
                  <button onClick={() => select(null)} className="mb-3 flex items-center gap-1 text-sm font-medium text-brand-700 lg:hidden">
                    <ChevronLeft size={16} aria-hidden /> Voltar à fila
                  </button>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-muted">{order.id} · entrada há {daysSince(order.entryDate)} dia(s)</p>
                      <h2 className="text-xl font-bold text-ink">{order.model}</h2>
                      <p className="text-sm text-muted">
                        {client?.name ?? 'Cliente não informado'}{order.serialNumber ? ` · Nº série ${order.serialNumber}` : ''}
                        {order.serviceType === 'Warranty' && <Badge tone="info" className="ml-2">Garantia</Badge>}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={order.status} />
                      {!locked && <Button variant="secondary" size="sm" icon={<Send size={14} />} onClick={() => setNotifyOpen(true)}>Avisar cliente</Button>}
                    </div>
                  </div>
                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted">Defeito relatado</dt><dd className="mt-0.5 text-ink">{order.faultDescription || '—'}</dd></div>
                    <div><dt className="text-xs font-semibold uppercase tracking-wide text-muted">Estado / acessórios</dt><dd className="mt-0.5 text-ink">{order.condition || '—'}{order.accessories?.length ? ` · ${order.accessories.join(', ')}` : ''}</dd></div>
                  </dl>
                </CardBody>
              </Card>

              {locked && <LockedOrderBanner order={order as ServiceOrder} />}
              <BillingReturnBanner orderId={order.id} link />

              {user && order.status !== OrderStatus.DELIVERED && (
                <WorkTimer orderId={order.id} userId={user.id} canWork={canWork} onChanged={() => setTimelineKey((k) => k + 1)} />
              )}

              {/* Passo a passo */}
              <Card>
                <CardHeader
                  title="Passo a passo do conserto"
                  description={progress.total ? `${progress.done} de ${progress.total} etapas concluídas${progress.requiredPending ? ` · faltam ${progress.requiredPending} obrigatória(s)` : ' · todas as obrigatórias feitas'}` : 'Aplique um roteiro para começar'}
                  action={canWork && steps.length > 0 && <Button variant="ghost" size="sm" icon={<ListChecks size={14} />} onClick={() => setShowApply(!showApply)}>Trocar roteiro</Button>}
                />
                <CardBody className="space-y-4">
                  {steps.length === 0 && !canWork && <p className="text-sm text-muted">Esta OS ainda não tem roteiro. O técnico define o passo a passo.</p>}
                  {canWork && (steps.length === 0 || showApply) && (
                    <div className="rounded-lg border border-dashed border-line-strong bg-surface-2/40 p-4">
                      <p className="mb-3 text-sm text-ink-2">{steps.length === 0 ? 'Esta OS ainda não tem roteiro. Escolha um modelo; você pode ajustar as etapas depois.' : 'Escolha o novo roteiro:'}</p>
                      <div className="flex flex-wrap items-end gap-2">
                        <Field label="Roteiro" className="min-w-[220px] flex-1">
                          {(p) => (
                            <Select {...p} value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                              {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.steps.length} etapas)</option>)}
                            </Select>
                          )}
                        </Field>
                        <Button onClick={apply} loading={applying} disabled={!templateId}>Aplicar roteiro</Button>
                        <Button variant="ghost" onClick={() => setTemplatesOpen(true)}>Gerenciar</Button>
                      </div>
                      {templates.length === 0 && <p className="mt-2 text-xs text-muted">Nenhum roteiro cadastrado. Use “Gerenciar” para criar o primeiro.</p>}
                    </div>
                  )}

                  {progress.total > 0 && <ProgressBar percent={progress.percent} />}

                  {groups.map(({ phase, steps: list }) => {
                    const gp = stepsProgress(list);
                    return (
                      <div key={phase}>
                        <div className="mb-1 flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-ink-2">{phase}</h3>
                          <span className="text-xs tabular-nums text-muted">{gp.done}/{gp.total}</span>
                        </div>
                        <ul className="divide-y divide-line/60">
                          {list.map((s) => (
                            <StepRow
                              key={s.id} step={s} readOnly={!canWork}
                              onToggle={() => toggle(s)} onPatch={(patch) => patchStep(s, patch)} onRemove={() => removeStep(s)}
                              photoCount={photos.filter((p) => p.stepId === s.id).length} photoBusy={stepPhoto.busy}
                              onPhoto={(files) => stepPhoto.pick(files, { stepId: s.id })}
                            />
                          ))}
                        </ul>
                      </div>
                    );
                  })}

                  {canWork && steps.length > 0 && (
                    <form onSubmit={(e) => { e.preventDefault(); void addCustom(); }} className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
                      <Select aria-label="Fase da nova etapa" value={newPhase} onChange={(e) => setNewPhase(e.target.value)} className="w-36">
                        {REPAIR_PHASES.map((p) => <option key={p}>{p}</option>)}
                      </Select>
                      <Input aria-label="Título da nova etapa" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Adicionar etapa só desta OS…" maxLength={200} className="min-w-[200px] flex-1" />
                      <Button type="submit" variant="secondary" icon={<Plus size={16} />} disabled={!newTitle.trim()}>Adicionar</Button>
                    </form>
                  )}
                </CardBody>
              </Card>

              <OrderPhotoPanel orderId={order.id} kind="entry" photos={photos} canEdit={false} onChanged={reloadPhotos} />

              <PhotoGallery orderId={order.id} photos={photos} steps={steps} canWork={canWork} onChanged={reloadPhotos} />

              {/* Peças: a confirmação de uso é o que baixa o estoque */}
              <PartsUsage
                order={order}
                parts={parts}
                canWork={canWork}
                onConfirm={(partId, qty) => confirmPartUsage(order.id, partId, qty).then((ok) => { if (ok) setTimelineKey((k) => k + 1); return ok; })}
                onConfirmAll={() => confirmAllPartUsage(order.id).then((ok) => { if (ok) setTimelineKey((k) => k + 1); return ok; })}
                onUndo={(partId, qty) => unconfirmPartUsage(order.id, partId, qty).then((ok) => { if (ok) setTimelineKey((k) => k + 1); return ok; })}
              />

              {/* Laudo */}
              <Card>
                <CardHeader title="Laudo técnico" description="Aparece para o cliente no acompanhamento." />
                <CardBody className="space-y-3">
                  <Textarea aria-label="Laudo técnico" rows={4} value={report} readOnly={!canWork} onChange={(e) => setReport(e.target.value)} placeholder="O que foi encontrado e o que foi feito…" />
                  {canWork && <div className="flex justify-end">
                    <Button variant="secondary" size="sm" onClick={saveReport} loading={busy} disabled={report === (order.technicalReport ?? '')}>Salvar laudo</Button>
                  </div>}
                </CardBody>
              </Card>

              {/* Avançar */}
              {canWork && <Card>
                <CardBody className="flex flex-wrap items-center gap-3">
                  {action && (
                    <Button size="lg" icon={<ArrowRight size={18} />} onClick={() => move(action.to)} loading={busy} disabled={blockedFinish}>{action.label}</Button>
                  )}
                  {order.status === OrderStatus.IN_REPAIR && (
                    <Button variant="secondary" onClick={() => move(OrderStatus.WAITING_PARTS)} disabled={busy}>Aguardar peça</Button>
                  )}
                  {order.status === OrderStatus.COMPLETED && (
                    <Link to="/orders" className="inline-flex h-10 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">Registrar entrega na OS</Link>
                  )}
                  {blockedFinish && <p className="text-sm text-amber-700">Conclua as {progress.requiredPending} etapa(s) obrigatória(s) restantes para finalizar.</p>}
                </CardBody>
              </Card>}

              {/* Último passo: enviar a nota ao faturamento */}
              <BillingPanel order={order as ServiceOrder} client={client} />

              {/* Histórico */}
              <Card>
                <CardHeader
                  title="Histórico e anotações" description="Tudo o que aconteceu nesta OS, com data e responsável."
                  action={<Button variant="ghost" size="sm" icon={<History size={14} />} onClick={() => setShowTimeline(!showTimeline)} aria-expanded={showTimeline}>{showTimeline ? 'Ocultar' : 'Mostrar'}</Button>}
                />
                {showTimeline && <CardBody><OrderTimeline orderId={order.id} refreshKey={timelineKey} allowNote={!locked} /></CardBody>}
              </Card>
            </div>
          )}
        </section>
      </div>

      <TemplatesModal open={templatesOpen} onClose={() => setTemplatesOpen(false)} onChanged={loadTemplates} />
      {order && <NotifyClient open={notifyOpen} onClose={() => setNotifyOpen(false)} order={order as ServiceOrder} client={client} settings={settings} onSent={() => setTimelineKey((k) => k + 1)} />}
    </div>
  );
};

export default Bench;
