import React, { useMemo } from 'react';
import { Clock, Hourglass, Timer, Wrench } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, Stat, StatusBadge } from '../ui';
import { BarList, DataTable, ExportButton, Note } from './Common';
import { formatDuration, type WorkSummary } from '../../lib/team';
import { servicesReport, type Period } from '../../lib/reports';
import type { OrderEvent, ServiceOrder } from '../../types';

const fmt1 = (n: number | null) => (n === null ? '—' : `${String(n).replace('.', ',')} d`);

export const ServicesReportView = ({
  orders, events, period, work, canSeeWork,
}: { orders: ServiceOrder[]; events: OrderEvent[]; period: Period; work: WorkSummary | null; canSeeWork: boolean }) => {
  const r = useMemo(() => servicesReport(orders, events, period), [orders, events, period]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="OS abertas no período" value={r.opened} icon={<Wrench size={20} />} hint={`${r.paid} pagas · ${r.warranty} garantia · ${r.returned} devolvida(s)`} />
        <Stat label="Concluídas no período" value={r.completed.length} icon={<Timer size={20} />} tone="blue" hint="chegaram a Pronto/Entregue" />
        <Stat label="Prazo médio" value={fmt1(r.avgDays)} icon={<Clock size={20} />} tone="amber" hint={r.medianDays === null ? 'sem conclusões no período' : `mediana ${fmt1(r.medianDays)} · da entrada até Pronto`} />
        <Stat label="Em aberto agora" value={r.openNow} icon={<Hourglass size={20} />} tone="slate" hint="inclui prontas aguardando retirada" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Fila atual por status" description="Todas as OS ainda abertas, independente do período." />
          <CardBody><BarList items={r.byStatus.map((s) => ({ label: s.status, value: s.count }))} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Idade das OS abertas" description="Quanto tempo estão na oficina desde a entrada." />
          <CardBody><BarList items={r.aging.map((a) => ({ label: a.label, value: a.count }))} /></CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="OS mais antigas em aberto" action={<ExportButton filename="servicos-abertas" headers={['OS', 'Modelo', 'Status', 'Tipo', 'Dias na oficina']}
          rows={r.oldest.map((o) => [o.order.id, o.order.model, o.order.status, o.order.serviceType === 'Warranty' ? 'Garantia' : 'Pago', o.days])} />} />
        <CardBody>
          <DataTable empty="Nenhuma OS aberta." columns={[{ label: 'OS' }, { label: 'Modelo' }, { label: 'Status' }, { label: 'Dias', align: 'right' }]}
            rows={r.oldest.map((o) => [<span key="i" className="font-mono text-xs">{o.order.id}</span>, o.order.model, <StatusBadge key="s" status={o.order.status} />, <Badge key="d" tone={o.days > 30 ? 'danger' : o.days > 15 ? 'warning' : 'neutral'}>{o.days}</Badge>])} />
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Modelos mais atendidos" action={<ExportButton filename="servicos-modelos" headers={['Modelo', 'OS', 'Garantia']} rows={r.topModels.map((m) => [m.model, m.count, m.warranty])} />} />
          <CardBody><BarList items={r.topModels.map((m) => ({ label: `${m.model}${m.warranty ? ` (${m.warranty} em garantia)` : ''}`, value: m.count }))} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Tempo de bancada por técnico" description="Pelo cronômetro das OS, dentro do período."
            action={work && <ExportButton filename="produtividade" headers={['Técnico', 'Horas', 'OS trabalhadas']} rows={work.byUser.map((u) => [u.userName, Math.round((u.seconds / 3600) * 100) / 100, u.orders])} />} />
          <CardBody>
            {!canSeeWork ? <Note>O tempo por técnico é visível só para o administrador.</Note>
              : !work ? <p className="py-6 text-center text-sm text-muted">Carregando…</p>
              : <DataTable empty="Nenhum tempo registrado no período."
                  columns={[{ label: 'Técnico' }, { label: 'Tempo', align: 'right' }, { label: 'OS', align: 'right' }, { label: 'Média/OS', align: 'right' }]}
                  rows={work.byUser.map((u) => [u.userName, formatDuration(u.seconds), u.orders, formatDuration(u.orders ? Math.round(u.seconds / u.orders) : 0)])} />}
          </CardBody>
        </Card>
      </div>
    </div>
  );
};
