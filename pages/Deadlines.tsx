import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, ExternalLink } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatusBadge } from '../components/ui';
import { SlaBadge } from '../components/sla/SlaBadge';
import { SlaRulesEditor } from '../components/sla/SlaRulesEditor';
import { can } from '../lib/permissions';
import { SLA_STATUSES } from '../lib/sla';

/** OS atrasadas e quase vencendo, da mais atrasada para a menos; o administrador ajusta os prazos aqui. */
const Deadlines = () => {
  const { user, orders, clients, orderSla } = useApp();
  const [only, setOnly] = useState<'all' | 'late'>('all');

  const rows = useMemo(() => orders
    .map((o) => ({ o, sla: orderSla[o.id], client: clients.find((c) => c.id === o.clientId) }))
    .filter((r) => r.sla && r.sla.level !== 'ok')
    .sort((a, b) => (a.sla.level === b.sla.level ? b.sla.elapsedDays - b.sla.limitDays - (a.sla.elapsedDays - a.sla.limitDays) : a.sla.level === 'late' ? -1 : 1)),
  [orders, clients, orderSla]);

  const late = rows.filter((r) => r.sla.level === 'late');
  const shown = only === 'late' ? late : rows;
  const byStatus = SLA_STATUSES.map((s) => ({ s, n: late.filter((r) => r.o.status === s).length })).filter((x) => x.n > 0);

  return (
    <div>
      <PageHeader title="Prazos" description="OS que estouraram o prazo da situação em que estão, ou estão perto de estourar." />

      <Card className="mb-6">
        <CardHeader
          title={`Atrasadas (${late.length}) · Quase vencendo (${rows.length - late.length})`}
          description={byStatus.length ? `Atrasadas por situação: ${byStatus.map((x) => `${x.s} ${x.n}`).join(' · ')}` : 'Da mais atrasada para a menos.'}
          action={
            <div role="group" aria-label="Filtro" className="flex gap-1">
              {(['all', 'late'] as const).map((k) => (
                <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${only === k ? 'bg-brand-600 text-white' : 'text-ink-2 hover:bg-surface-2'}`}>
                  {k === 'all' ? 'Todas' : 'Só atrasadas'}
                </button>
              ))}
            </div>
          }
        />
        {shown.length === 0 ? (
          <EmptyState icon={<CheckCircle2 size={28} />} title="Nenhuma OS fora do prazo" description="Tudo dentro do prazo de cada situação." />
        ) : (
          <ul>
            {shown.map(({ o, sla, client }) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 first:border-t-0">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                    <span className="font-mono text-[13px]">{o.id}</span><StatusBadge status={o.status} /><SlaBadge sla={sla} />
                  </p>
                  <p className="truncate text-sm text-ink-2">{client?.name ?? 'Cliente não informado'} · {o.model}</p>
                  <p className="text-xs text-muted">
                    <Clock size={11} className="mr-1 inline" aria-hidden />
                    Nesta situação desde {new Date(sla.since).toLocaleDateString('pt-BR')} ({sla.elapsedDays} {sla.elapsedDays === 1 ? 'dia' : 'dias'}) · prazo de {sla.limitDays} {sla.limitDays === 1 ? 'dia' : 'dias'}
                  </p>
                </div>
                <Link to={`/bench?os=${encodeURIComponent(o.id)}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
                  Abrir na Bancada <ExternalLink size={14} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {can(user, 'sla.edit') ? <SlaRulesEditor /> : <Badge>Só o administrador ajusta os prazos.</Badge>}
    </div>
  );
};

export default Deadlines;
