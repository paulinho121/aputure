import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, PackageSearch, ShieldCheck, Timer } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, Stat } from '../ui';
import { BarList, DataTable, ExportButton } from './Common';
import { brl } from '../../lib/money';
import { REQUEST_LABEL, REQUEST_TONE, itemsText } from '../../lib/partRequests';
import { warrantyReport, type Period } from '../../lib/reports';
import { fmtDate } from '../../lib/warranty';
import type { PartRequest, ProductRegistration, ServiceOrder } from '../../types';

export const WarrantyReportView = ({
  orders, requests, registrations, period,
}: { orders: ServiceOrder[]; requests: PartRequest[]; registrations: ProductRegistration[]; period: Period }) => {
  const r = useMemo(() => warrantyReport(orders, requests, registrations, period), [orders, requests, registrations, period]);
  const q = r.requests;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="OS em garantia" value={r.orders} icon={<ShieldCheck size={20} />} hint={`${String(r.share).replace('.', ',')}% das OS do período`} />
        <Stat label="Custo de garantias" value={brl(r.cost)} icon={<ShieldCheck size={20} />} tone="amber" hint="só OS concluídas (peças + mão de obra)" />
        <Stat label="Peças aguardando" value={q.open.length} icon={<PackageSearch size={20} />} tone="blue" hint={q.late ? `${q.late} com previsão vencida` : 'nenhuma atrasada'} />
        <Stat label="Espera média" value={q.avgWaitDays === null ? '—' : `${String(q.avgWaitDays).replace('.', ',')} d`} icon={<Timer size={20} />} tone="slate" hint="da solicitação à chegada" />
      </div>

      <Card>
        <CardHeader title="Pedidos de peças em aberto" description="Do pedido à Aputure até a chegada. Atrasados primeiro."
          action={<ExportButton filename="garantia-pedidos-abertos" headers={['OS', 'Nº portal', 'Peças', 'Status', 'Solicitado', 'Previsão', 'Rastreio', 'Dias de espera', 'Atrasado']}
            rows={q.open.map(({ request: p, days, late }) => [p.orderId, p.portalRef ?? '', itemsText(p.items), REQUEST_LABEL[p.status], fmtDate(p.requestedAt.slice(0, 10)), fmtDate(p.eta), p.trackingCode ?? '', days, late ? 'sim' : 'não'])} />} />
        <CardBody>
          <DataTable empty="Nenhum pedido de peças em aberto."
            columns={[{ label: 'OS' }, { label: 'Peças' }, { label: 'Status' }, { label: 'Previsão' }, { label: 'Espera', align: 'right' }]}
            rows={q.open.slice(0, 30).map(({ request: p, days, late }) => [
              <div key="o"><Link to="/warranty-parts" className="font-mono text-xs text-brand-700 hover:underline">{p.orderId}</Link>{p.portalRef && <p className="text-xs text-muted">Portal {p.portalRef}</p>}</div>,
              <span key="i" className="text-ink-2">{itemsText(p.items)}</span>,
              <Badge key="s" tone={REQUEST_TONE[p.status]} dot>{REQUEST_LABEL[p.status]}</Badge>,
              <span key="e" className="inline-flex items-center gap-1">{fmtDate(p.eta)}{late && <Badge tone="danger"><AlertTriangle size={11} aria-hidden /> atrasado</Badge>}</span>,
              `${days} d`,
            ])} />
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Garantias por modelo" action={<ExportButton filename="garantia-modelos" headers={['Modelo', 'OS em garantia', 'Custo']} rows={r.byModel.map((m) => [m.model, m.count, m.cost])} />} />
          <CardBody><BarList items={r.byModel.map((m) => ({ label: `${m.model} · ${brl(m.cost)}`, value: m.count }))} format={(n) => `${n} OS`} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Cadastros de garantia dos clientes" description="Produtos registrados com nota fiscal." action={<Link to="/warranty" className="text-sm font-medium text-brand-700 hover:underline">Abrir fila</Link>} />
          <CardBody className="space-y-4">
            <ul className="grid grid-cols-3 gap-3 text-sm">
              <li><p className="text-xs font-semibold uppercase text-muted">Pendentes</p><p className="text-xl font-bold tabular-nums text-ink">{r.registrations.pending}</p>{r.registrations.oldestPendingDays !== null && <p className="text-xs text-muted">mais antigo: {r.registrations.oldestPendingDays} d</p>}</li>
              <li><p className="text-xs font-semibold uppercase text-muted">Aprovados</p><p className="text-xl font-bold tabular-nums text-ink">{r.registrations.approved}</p></li>
              <li><p className="text-xs font-semibold uppercase text-muted">Recusados</p><p className="text-xl font-bold tabular-nums text-ink">{r.registrations.rejected}</p></li>
            </ul>
            {r.registrations.byBrand.length > 0 && <BarList items={r.registrations.byBrand.map((b) => ({ label: b.brand, value: b.count }))} format={(n) => `${n} aprov.`} />}
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Garantias que vencem em 30 dias</p>
              {r.registrations.expiringSoon.length === 0 ? <p className="text-sm text-muted">Nenhuma.</p> : (
                <ul className="space-y-1 text-sm">{r.registrations.expiringSoon.slice(0, 8).map((g) => <li key={g.id} className="flex justify-between gap-3"><span className="truncate text-ink-2">{g.brand} {g.model} · {g.customerName}</span><span className="shrink-0 tabular-nums text-muted">{fmtDate(g.warrantyEnd)}</span></li>)}</ul>
              )}
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
};
