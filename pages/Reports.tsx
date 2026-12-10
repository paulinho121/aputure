import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, DollarSign, ShieldCheck, Wrench } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState, PageHeader, toast } from '../components/ui';
import { PeriodPicker } from '../components/reports/Common';
import { FinanceReport } from '../components/reports/FinanceReport';
import { StockReportView } from '../components/reports/StockReport';
import { ServicesReportView } from '../components/reports/ServicesReport';
import { WarrantyReportView } from '../components/reports/WarrantyReport';
import { resolvePeriod, type PeriodId } from '../lib/reports';
import { fetchMovementsSince, fetchStatusEventsSince } from '../lib/reportData';
import { fetchPartRequests } from '../lib/partRequests';
import { fetchAllRegistrations } from '../lib/warranty';
import { workSummary, type WorkSummary } from '../lib/team';
import { can } from '../lib/permissions';
import { cn } from '../lib/cn';
import type { OrderEvent, PartRequest, ProductRegistration, StockMovement } from '../types';

type Tab = 'finance' | 'stock' | 'services' | 'warranty';
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'finance', label: 'Faturamento', icon: <DollarSign size={16} aria-hidden /> },
  { id: 'stock', label: 'Estoque', icon: <Boxes size={16} aria-hidden /> },
  { id: 'services', label: 'Serviços', icon: <Wrench size={16} aria-hidden /> },
  { id: 'warranty', label: 'Garantia', icon: <ShieldCheck size={16} aria-hidden /> },
];

/** Relatórios de gestão. Cada aba busca seus dados extras só quando é aberta. */
const Reports = () => {
  const { orders, parts, user } = useApp();
  const [tab, setTab] = useState<Tab>('finance');
  const [periodId, setPeriodId] = useState<PeriodId>('month');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const period = useMemo(() => resolvePeriod(periodId, { start, end }), [periodId, start, end]);

  const [movements, setMovements] = useState<StockMovement[] | null>(null);
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [work, setWork] = useState<WorkSummary | null>(null);
  const [requests, setRequests] = useState<PartRequest[] | null>(null);
  const [regs, setRegs] = useState<ProductRegistration[] | null>(null);
  const [failed, setFailed] = useState('');
  const canSeeWork = can(user, 'team.manage');

  const guard = useCallback(<T,>(p: Promise<T>, set: (v: T) => void, what: string) => {
    let live = true;
    p.then((v) => { if (live) { set(v); setFailed(''); } }).catch(() => { if (live) { setFailed(what); toast.error(`Não foi possível carregar ${what}.`); } });
    return () => { live = false; };
  }, []);

  const fromKey = period.from.getTime();
  useEffect(() => {
    if (tab === 'stock') { setMovements(null); return guard(fetchMovementsSince(period.from), setMovements, 'o extrato de estoque'); }
    if (tab === 'services') {
      setEvents(null); setWork(null);
      const stop1 = guard(fetchStatusEventsSince(period.from), setEvents, 'o histórico das OS');
      const stop2 = canSeeWork ? guard(workSummary(period.from, period.to), setWork, 'o tempo de bancada') : () => {};
      return () => { stop1(); stop2(); };
    }
    if (tab === 'warranty') {
      setRequests(null); setRegs(null);
      const a = guard(fetchPartRequests(), setRequests, 'os pedidos de peças');
      const b = guard(fetchAllRegistrations(), setRegs, 'os cadastros de garantia');
      return () => { a(); b(); };
    }
  }, [tab, fromKey, period.to.getTime(), canSeeWork, guard]); // eslint-disable-line react-hooks/exhaustive-deps

  const loading = <p className="py-10 text-center text-sm text-muted" role="status">Carregando…</p>;

  return (
    <div className="space-y-5">
      <PageHeader title="Relatórios" description="Números para acompanhar e administrar o negócio. Cada quadro pode ser exportado para planilha."
        actions={<PeriodPicker value={periodId} onChange={setPeriodId} start={start} end={end} onRange={(s, e) => { setStart(s); setEnd(e); }} />} />

      <div role="tablist" aria-label="Relatórios" className="inline-flex flex-wrap rounded-lg bg-surface-2 p-1">
        {TABS.map((t) => (
          <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="report-panel" onClick={() => setTab(t.id)}
            className={cn('flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors', tab === t.id ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="report-panel" aria-labelledby={`tab-${tab}`}>
        {failed ? <EmptyState title={`Não foi possível carregar ${failed}`} description="Verifique a conexão e troque de aba para tentar de novo." /> : (
          <>
            {tab === 'finance' && <FinanceReport orders={orders} period={period} />}
            {tab === 'stock' && (movements ? <StockReportView parts={parts} movements={movements} period={period} /> : loading)}
            {tab === 'services' && (events ? <ServicesReportView orders={orders} events={events} period={period} work={work} canSeeWork={canSeeWork} /> : loading)}
            {tab === 'warranty' && (requests && regs ? <WarrantyReportView orders={orders} requests={requests} registrations={regs} period={period} /> : loading)}
          </>
        )}
      </div>
    </div>
  );
};

export default Reports;
