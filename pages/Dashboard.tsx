import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Boxes, CheckCircle2, ClipboardCheck, DollarSign, LayoutDashboard, Package, ShoppingCart, Users, Wrench, AlertTriangle, Hourglass } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { OrderStatus, type ServiceOrder } from '../types';
import Billing from '../components/dashboard/Billing';
import { isInProgress } from '../lib/status';
import { availabilityOf, reservedByPart, stockAlerts, type StockLevel } from '../lib/stock';
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatusBadge, type Tone } from '../components/ui';
import { cn } from '../lib/cn';

type KpiTone = 'brand' | 'amber' | 'red' | 'blue' | 'green' | 'slate';
const KPI_TONE: Record<KpiTone, string> = {
  brand: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  red: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  green: 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300',
  slate: 'bg-surface-2 text-ink-2',
};

/** Indicador clicável: leva para a tela onde o número se resolve. */
const Kpi = ({ to, label, value, hint, icon, tone }: { to: string; label: string; value: React.ReactNode; hint: string; icon: React.ReactNode; tone: KpiTone }) => (
  <Link
    to={to}
    className="group block rounded-xl border border-line bg-surface p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 sm:p-5"
  >
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
        <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-ink">{value}</p>
      </div>
      <div className={cn('hidden shrink-0 rounded-lg p-2.5 sm:block', KPI_TONE[tone])} aria-hidden>{icon}</div>
    </div>
    {/* No celular os 4 indicadores ficam em grade 2×2: sem ícone e sem a frase de apoio, só o número e o toque que leva à lista. */}
    <p className="mt-3 hidden items-start justify-between gap-2 text-xs text-muted sm:flex">
      <span>{hint}</span>
      <ArrowUpRight size={14} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
    </p>
  </Link>
);

const PIPELINE: { status: OrderStatus; bar: string }[] = [
  { status: OrderStatus.PENDING, bar: 'bg-slate-400' },
  { status: OrderStatus.DIAGNOSING, bar: 'bg-blue-500' },
  { status: OrderStatus.WAITING_APPROVAL, bar: 'bg-amber-500' },
  { status: OrderStatus.WAITING_PARTS, bar: 'bg-orange-500' },
  { status: OrderStatus.WAITING_MAINTENANCE, bar: 'bg-sky-500' },
  { status: OrderStatus.IN_REPAIR, bar: 'bg-brand-500' },
  { status: OrderStatus.COMPLETED, bar: 'bg-green-500' },
];

const LEVEL_TONE: Record<StockLevel, Tone> = { ok: 'success', low: 'warning', short: 'danger', out: 'danger' };
const LEVEL_LABEL: Record<StockLevel, string> = { ok: 'Normal', low: 'Estoque baixo', short: 'Reservas > saldo', out: 'Sem estoque' };

const MS_DAY = 86_400_000;
const daysSince = (iso: string) => {
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((Date.now() - t) / MS_DAY));
};
const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
};
const OPEN_EXCLUDED: string[] = [OrderStatus.COMPLETED, OrderStatus.DELIVERED, OrderStatus.RETURN];

const DashboardOverview = () => {
  const { orders, parts, clients, purchaseOrders, orderSla } = useApp();
  const slaLevels = Object.values(orderSla);
  const lateCount = slaLevels.filter((s) => s.level === 'late').length;
  const warnCount = slaLevels.filter((s) => s.level === 'warn').length;

  const m = useMemo(() => {
    const reserved = reservedByPart(orders, purchaseOrders);
    const alerts = stockAlerts(parts, reserved);
    const count = (s: OrderStatus) => orders.filter((o) => o.status === s).length;
    const pipeline = PIPELINE.map((p) => ({ ...p, n: count(p.status) }));
    const pipelineTotal = pipeline.reduce((s, p) => s + p.n, 0);
    const byEntry = (a: ServiceOrder, b: ServiceOrder) => new Date(a.entryDate).getTime() - new Date(b.entryDate).getTime();
    return {
      active: orders.filter((o) => isInProgress(o.status)).length,
      approval: count(OrderStatus.WAITING_APPROVAL),
      ready: count(OrderStatus.COMPLETED),
      delivered: count(OrderStatus.DELIVERED),
      returned: count(OrderStatus.RETURN),
      alerts,
      outCount: parts.filter((p) => availabilityOf(p, reserved).level === 'out').length,
      pipeline,
      pipelineTotal,
      oldest: orders.filter((o) => !OPEN_EXCLUDED.includes(o.status)).sort(byEntry).slice(0, 6),
      recent: [...orders].sort((a, b) => byEntry(b, a)).slice(0, 6),
    };
  }, [orders, parts, purchaseOrders]);

  const clientName = (id: string) => clients.find((c) => c.id === id)?.name;

  return (
    <div className="space-y-6">
      {(lateCount > 0 || warnCount > 0) && (
        <Link
          to="/prazos"
          className={cn('flex items-center gap-3 rounded-xl border px-5 py-3 text-sm transition-colors', lateCount > 0
            ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300'
            : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300')}
        >
          <Hourglass size={18} aria-hidden />
          <span className="flex-1">
            <strong>{lateCount > 0 ? `${lateCount} ${lateCount === 1 ? 'OS atrasada' : 'OS atrasadas'}` : `${warnCount} ${warnCount === 1 ? 'OS vence' : 'OS vencem'} em breve`}</strong>
            {lateCount > 0 && warnCount > 0 ? ` · ${warnCount} quase vencendo` : ''}
            {' '}— {lateCount > 0 ? 'passaram do prazo da situação em que estão.' : 'estão perto de passar do prazo da situação em que estão.'}
          </span>
          <ArrowUpRight size={16} aria-hidden />
        </Link>
      )}
      <section aria-label="Indicadores" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi to="/bench" label="Em manutenção" value={m.active} hint="OS em andamento na bancada" icon={<Wrench size={20} />} tone="blue" />
        <Kpi to="/quotes" label="Aguardando aprovação" value={m.approval} hint="Orçamentos enviados ao cliente" icon={<ClipboardCheck size={20} />} tone="amber" />
        <Kpi to={`/orders?filtro=${encodeURIComponent(OrderStatus.COMPLETED)}`} label="Prontos p/ entrega" value={m.ready} hint="Consertos finalizados" icon={<CheckCircle2 size={20} />} tone="green" />
        <Kpi
          to="/inventory" label="Alertas de estoque" value={m.alerts.length}
          hint={m.outCount > 0 ? `${m.outCount} peça(s) sem estoque` : 'Baixo ou com reservas acima do saldo'}
          icon={<AlertTriangle size={20} />} tone={m.alerts.length > 0 ? 'red' : 'slate'}
        />
      </section>

      <Card>
        <dl className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {[
            { label: 'Clientes cadastrados', value: clients.length, icon: <Users size={18} />, to: '/clients' },
            { label: 'Peças no catálogo', value: parts.length, icon: <Boxes size={18} />, to: '/inventory' },
            { label: 'Vendas de peças', value: purchaseOrders.length, icon: <ShoppingCart size={18} />, to: '/purchase-orders' },
          ].map((s) => (
            <Link key={s.label} to={s.to} className="flex items-center gap-3 px-5 py-4 transition-colors hover:bg-surface-2">
              <span className="rounded-lg bg-surface-2 p-2 text-ink-2" aria-hidden>{s.icon}</span>
              <div>
                <dt className="text-xs text-muted">{s.label}</dt>
                <dd className="text-xl font-bold tabular-nums text-ink">{s.value.toLocaleString('pt-BR')}</dd>
              </div>
            </Link>
          ))}
        </dl>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 2xl:grid-cols-3">
        {/* Fluxo de serviços */}
        <Card className="2xl:col-span-2">
          <CardHeader title="Fluxo de serviços" description={`${m.pipelineTotal} OS em aberto, por etapa`} />
          <div className="p-5">
            {m.pipelineTotal === 0 ? (
              <EmptyState icon={<Wrench size={24} aria-hidden />} title="Nenhuma OS em aberto" description="As OS recebidas aparecem aqui, etapa por etapa." />
            ) : (
              <>
                <div className="flex h-3 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={m.pipeline.map((p) => `${p.status}: ${p.n}`).join(', ')}>
                  {m.pipeline.filter((p) => p.n > 0).map((p) => (
                    <div key={p.status} className={cn('h-full first:rounded-l-full last:rounded-r-full', p.bar)} style={{ width: `${(p.n / m.pipelineTotal) * 100}%` }} title={`${p.status}: ${p.n}`} />
                  ))}
                </div>
                <ul className="mt-5 grid grid-cols-1 gap-x-8 gap-y-1 2xl:grid-cols-2">
                  {m.pipeline.map((p) => (
                    <li key={p.status} className="border-b border-line last:border-b-0 2xl:[&:nth-last-child(2)]:border-b-0">
                      <Link to={`/orders?filtro=${encodeURIComponent(p.status)}`} className="flex items-center gap-3 rounded-md py-2.5 text-sm transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50" aria-label={`${p.status}: ${p.n}. Ver as OS`}>
                        <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', p.bar)} aria-hidden />
                        <span className="flex-1 text-ink-2">{p.status}</span>
                        <span className="w-14 text-right text-xs tabular-nums text-muted">{Math.round((p.n / m.pipelineTotal) * 100)}%</span>
                        <span className="w-10 text-right font-semibold tabular-nums text-ink">{p.n}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-xs text-muted">Encerradas: {m.delivered} entregue(s) · {m.returned} devolução(ões)</p>
              </>
            )}
          </div>
        </Card>

        {/* Entradas recentes */}
        <Card>
          <CardHeader title="Entradas recentes" description="Últimas OS recebidas" action={<Link to="/orders" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver todas</Link>} />
          {m.recent.length === 0 ? (
            <EmptyState title="Sem entradas ainda" />
          ) : (
            <ul className="divide-y divide-line">
              {m.recent.map((o) => (
                <li key={o.id}>
                  <Link to={`/orders?os=${encodeURIComponent(o.id)}`} className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-surface-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{o.model}</p>
                      <p className="truncate text-xs text-muted"><span className="font-mono">{o.id}</span> · {fmtDate(o.entryDate)}</p>
                    </div>
                    <StatusBadge status={o.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Mais antigas em aberto */}
        <Card className="2xl:col-span-2">
          <CardHeader title="Há mais tempo na oficina" description="OS em aberto mais antigas: onde o prazo pode estourar" action={<Link to="/bench" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">Abrir bancada</Link>} />
          {m.oldest.length === 0 ? (
            <EmptyState icon={<CheckCircle2 size={24} aria-hidden />} title="Tudo em dia" description="Não há OS em aberto no momento." />
          ) : (
            <ul className="divide-y divide-line">
              {m.oldest.map((o) => {
                const days = daysSince(o.entryDate);
                const tone: Tone = days >= 30 ? 'danger' : days >= 15 ? 'warning' : 'neutral';
                return (
                  <li key={o.id}>
                    <Link to={`/bench?os=${encodeURIComponent(o.id)}`} className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-surface-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{o.model}</p>
                        <p className="truncate text-xs text-muted"><span className="font-mono">{o.id}</span>{clientName(o.clientId) ? ` · ${clientName(o.clientId)}` : ''}</p>
                      </div>
                      <StatusBadge status={o.status} />
                      <Badge tone={tone}>{days} {days === 1 ? 'dia' : 'dias'}</Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Estoque em atenção */}
        <Card>
          <CardHeader title="Estoque em atenção" description="Peças que precisam de reposição" action={<Link to="/inventory" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver estoque</Link>} />
          {m.alerts.length === 0 ? (
            <EmptyState icon={<Package size={24} aria-hidden />} title="Estoque saudável" description="Nenhuma peça abaixo do mínimo." />
          ) : (
            <ul className="divide-y divide-line">
              {m.alerts.slice(0, 6).map((a) => (
                <li key={a.part.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{a.part.name}</p>
                    <p className="truncate text-xs text-muted"><span className="font-mono">{a.part.code}</span> · disp. {a.available} de {a.quantity}</p>
                  </div>
                  <Badge tone={LEVEL_TONE[a.level]} dot>{LEVEL_LABEL[a.level]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
};

const TABS = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
  { id: 'billing', label: 'Faturamento', icon: DollarSign },
] as const;

const Dashboard = () => {
  const [activeTab, setActiveTab] = useState<'overview' | 'billing'>('overview');
  const today = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" description={`Visão geral da assistência · ${today}`} />

      <div role="tablist" aria-label="Seções do dashboard" className="-mt-2 flex gap-1 border-b border-line">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id} role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
            className={cn('-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors', activeTab === id ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted hover:text-ink')}
          >
            <Icon size={16} aria-hidden /> {label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' ? <DashboardOverview /> : <BillingTab />}
    </div>
  );
};

const BillingTab = () => {
  const { orders, purchaseOrders } = useApp();
  return <Billing orders={orders} purchaseOrders={purchaseOrders} />;
};

export default Dashboard;
