import React, { useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LabelList, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { DollarSign, Receipt, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { Card, CardBody, CardHeader, EmptyState, Stat } from '../ui';
import { ExportButton } from './Common';
import { summarizeFinance } from '../../lib/finance';
import { brl, orderBreakdown } from '../../lib/money';
import { deltaPercent, inPeriod, previousPeriod, type Period } from '../../lib/reports';
import type { ServiceOrder } from '../../types';

/** Faturamento das OS no período (mesma regra do painel: garantia não é receita). */
export const FinanceReport = ({ orders, period }: { orders: ServiceOrder[]; period: Period }) => {
  const { current, delta, rows } = useMemo(() => {
    const cur = orders.filter((o) => inPeriod(o.entryDate, period));
    const prevP = previousPeriod(period);
    const prev = prevP ? summarizeFinance(orders.filter((o) => inPeriod(o.entryDate, prevP))) : null;
    const c = summarizeFinance(cur);
    return {
      current: c,
      delta: prev ? deltaPercent(c.revenue.total, prev.revenue.total) : null,
      rows: cur.map((o) => {
        const b = orderBreakdown(o);
        return [o.id, o.entryDate.slice(0, 10), o.model, b.isWarranty ? 'Garantia' : 'Pago', o.status, b.partsNet, b.labor, b.shipping, b.billed, b.isWarranty ? b.total : 0];
      }),
    };
  }, [orders, period]);

  const breakdown = [
    { name: 'Peças', value: current.revenue.parts, fill: '#3B82F6' },
    { name: 'Serviços', value: current.revenue.labor, fill: '#10B981' },
    { name: 'Frete', value: current.revenue.shipping, fill: '#6366F1' },
  ];
  const pie = [{ name: 'Pago', value: current.paidCount }, { name: 'Garantia', value: current.warrantyCount }];
  const total = current.revenue.total || 1;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Receita de serviços" value={brl(current.revenue.total)} icon={<DollarSign size={20} />}
          hint={delta === null ? `${current.paidCount} serviço(s) pago(s)` : `${delta >= 0 ? '+' : ''}${String(delta).replace('.', ',')}% vs. período anterior · ${current.paidCount} serviço(s)`} />
        <Stat label="Ticket médio" value={brl(current.averageTicket)} icon={<Receipt size={20} />} tone="blue" hint="por serviço pago" />
        <Stat label="Custo de garantias" value={brl(current.warrantyCost)} icon={<ShieldCheck size={20} />} tone="amber" hint={`${current.warrantyCount} garantia(s) concluída(s)`} />
        <Stat label="Previsto (em andamento)" value={brl(current.pending)} icon={delta !== null && delta < 0 ? <TrendingDown size={20} /> : <TrendingUp size={20} />} tone="slate" hint="OS ainda não concluídas" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Composição da receita" action={<ExportButton filename="faturamento-os" headers={['OS', 'Entrada', 'Modelo', 'Tipo', 'Status', 'Peças', 'Mão de obra', 'Frete', 'Cobrado', 'Custo garantia']} rows={rows} />} />
          <CardBody>
            <ul className="mb-4 grid grid-cols-3 gap-3 text-sm">
              {breakdown.map((b) => (
                <li key={b.name}><p className="text-xs font-semibold uppercase text-muted">{b.name}</p><p className="font-bold tabular-nums text-ink">{brl(b.value)}</p><p className="text-xs text-muted">{Math.round((b.value / total) * 100)}%</p></li>
              ))}
            </ul>
            <div className="h-56" role="img" aria-label="Gráfico de barras da composição da receita">
              <ResponsiveContainer width="100%" height="100%">
                {/* Sem eixo de números: o valor vem escrito na ponta de cada barra (o eixo em "k" virava "0k" para valores pequenos). */}
                <BarChart data={breakdown} layout="vertical" margin={{ left: 10, right: 90 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" hide domain={[0, 'dataMax']} />
                  <YAxis dataKey="name" type="category" width={70} tickLine={false} axisLine={false} />
                  <Tooltip formatter={(v: number) => brl(v)} />
                  <Bar dataKey="value" name="Valor" radius={[0, 4, 4, 0]} barSize={32} minPointSize={3}>
                    {breakdown.map((e) => <Cell key={e.name} fill={e.fill} />)}
                    <LabelList dataKey="value" position="right" formatter={(v: number) => brl(v)} className="fill-ink text-xs font-semibold" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Pagos x garantia" description="Quantidade de serviços concluídos no período." />
          <CardBody>
            {current.paidCount + current.warrantyCount === 0 ? (
              <EmptyState title="Nenhum serviço concluído neste período" description="Quando houver OS concluídas, a divisão entre pagos e garantia aparece aqui. Tente um período maior." />
            ) : (
              <div className="h-56" role="img" aria-label={`Serviços concluídos: ${current.paidCount} pagos e ${current.warrantyCount} em garantia`}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pie} cx="50%" cy="50%" innerRadius={55} outerRadius={80} paddingAngle={4} dataKey="value">
                      {pie.map((e, i) => <Cell key={e.name} fill={['#10B981', '#F59E0B'][i]} />)}
                    </Pie>
                    {/* A quantidade vem na legenda (Pago: 3), em vez de um número solto colado no anel. */}
                    <Tooltip /><Legend formatter={(name: string) => `${name}: ${pie.find((p) => p.name === name)?.value ?? 0}`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
};
