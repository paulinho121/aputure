import React, { useMemo, useState } from 'react';
import { ServiceOrder, PurchaseOrder } from '../../types';
import { XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, AreaChart, Area } from 'recharts';
import { DollarSign, TrendingUp, CreditCard, X } from 'lucide-react';
import { summarizeFinance } from '../../lib/finance';
import { brl } from '../../lib/money';
import { Button, Card, CardHeader, EmptyState, Input, Stat } from '../ui';
import { cn } from '../../lib/cn';

interface BillingProps {
    orders: ServiceOrder[];
    purchaseOrders: PurchaseOrder[];
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const PRESETS: { id: string; label: string; range: () => [string, string] }[] = [
    { id: 'month', label: 'Este mês', range: () => { const n = new Date(); return [iso(new Date(n.getFullYear(), n.getMonth(), 1)), iso(n)]; } },
    { id: '30d', label: 'Últimos 30 dias', range: () => { const n = new Date(); return [iso(new Date(n.getTime() - 29 * 86_400_000)), iso(n)]; } },
    { id: 'year', label: 'Este ano', range: () => { const n = new Date(); return [iso(new Date(n.getFullYear(), 0, 1)), iso(n)]; } },
    { id: 'all', label: 'Tudo', range: () => ['', ''] },
];

const inRange = (entryDate: string, startDate: string, endDate: string) => {
    if (!startDate && !endDate) return true;
    const orderDate = new Date(entryDate);
    const start = startDate ? new Date(startDate) : null;
    const end = endDate ? new Date(endDate) : null;
    if (end) end.setHours(23, 59, 59, 999); // inclui o dia final inteiro
    if (start && orderDate < start) return false;
    if (end && orderDate > end) return false;
    return true;
};

const Billing: React.FC<BillingProps> = ({ orders, purchaseOrders }) => {
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    const filteredOrders = useMemo(() => orders.filter((o) => inRange(o.entryDate, startDate, endDate)), [orders, startDate, endDate]);
    const filteredPurchaseOrders = useMemo(() => purchaseOrders.filter((o) => inRange(o.entryDate, startDate, endDate)), [purchaseOrders, startDate, endDate]);

    // Toda a regra (desconto %, garantia fora da receita, ordem cronológica) vive em lib/finance.
    const stats = useMemo(
        () => summarizeFinance(filteredOrders, filteredPurchaseOrders),
        [filteredOrders, filteredPurchaseOrders]
    );

    const filtered = !!(startDate || endDate);
    const period = filtered ? 'No período selecionado' : undefined;
    const activePreset = PRESETS.find((p) => { const [s, e] = p.range(); return s === startDate && e === endDate; })?.id;

    const breakdown = [
        { label: 'Em peças', value: stats.revenue.parts },
        { label: 'Em mão de obra', value: stats.revenue.labor },
        { label: 'Em frete', value: stats.revenue.shipping },
        { label: 'Custo de garantia', value: stats.warrantyCost, negative: true },
    ];

    return (
        <div className="space-y-6">
            <Card>
                <div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between">
                    <div role="group" aria-label="Período rápido" className="flex flex-wrap gap-2">
                        {PRESETS.map((p) => (
                            <button
                                key={p.id} type="button" aria-pressed={activePreset === p.id}
                                onClick={() => { const [s, e] = p.range(); setStartDate(s); setEndDate(e); }}
                                className={cn('h-9 rounded-full border px-4 text-sm font-semibold transition-colors', activePreset === p.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-2')}
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                        <label className="text-xs font-semibold uppercase tracking-wide text-ink-2">De
                            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="mt-1 w-40" />
                        </label>
                        <label className="text-xs font-semibold uppercase tracking-wide text-ink-2">Até
                            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="mt-1 w-40" />
                        </label>
                        {filtered && <Button variant="ghost" icon={<X size={16} />} onClick={() => { setStartDate(''); setEndDate(''); }}>Limpar</Button>}
                    </div>
                </div>
            </Card>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Stat label="Faturamento total" value={brl(stats.revenue.total)} hint={period ?? 'Ordens finalizadas ou entregues'} icon={<DollarSign size={20} />} tone="brand" />
                <Stat label="Faturamento pendente" value={brl(stats.pending)} hint={period ?? 'Ordens em andamento'} icon={<TrendingUp size={20} />} tone="blue" />
                <Stat label="Ticket médio" value={brl(stats.averageTicket)} hint={period ?? 'Por ordem faturada'} icon={<CreditCard size={20} />} tone="slate" />
            </div>

            <Card>
                <dl className="grid grid-cols-2 divide-x divide-y divide-line lg:grid-cols-4 lg:divide-y-0">
                    {breakdown.map((b) => (
                        <div key={b.label} className="px-5 py-4">
                            <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{b.label}</dt>
                            <dd className={cn('mt-1 text-xl font-bold tabular-nums', b.negative && b.value > 0 ? 'text-red-600' : 'text-ink')}>{brl(b.value)}</dd>
                        </div>
                    ))}
                </dl>
            </Card>

            <Card>
                <CardHeader title="Receita mensal" description="Realizado (finalizadas/entregues) × previsto (em andamento)" />
                <div className="p-5">
                    {stats.monthly.length === 0 ? (
                        <EmptyState title="Sem movimento no período" description="Ajuste o período para ver a receita por mês." />
                    ) : (
                        <div className="h-80 [&_.recharts-cartesian-axis-tick_text]:fill-muted [&_.recharts-cartesian-grid_line]:stroke-line [&_.recharts-legend-item-text]:!text-ink-2">
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={stats.monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                                    <defs>
                                        <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#04b099" stopOpacity={0.25} />
                                            <stop offset="95%" stopColor="#04b099" stopOpacity={0} />
                                        </linearGradient>
                                        <linearGradient id="colorPending" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2} />
                                            <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                    <XAxis dataKey="name" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                                    <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={64} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)} mil` : String(v))} />
                                    <Tooltip
                                        formatter={(value: number) => brl(value)}
                                        contentStyle={{ borderRadius: 8, border: '1px solid rgb(var(--line))', background: 'rgb(var(--surface))', color: 'rgb(var(--ink))', boxShadow: '0 4px 12px rgb(0 0 0 / 0.12)' }}
                                        labelStyle={{ color: 'rgb(var(--ink))', fontWeight: 600 }}
                                        itemStyle={{ color: 'rgb(var(--ink-2))' }}
                                    />
                                    <Legend iconType="circle" />
                                    <Area type="monotone" dataKey="revenue" name="Realizado" stroke="#04b099" strokeWidth={2} fillOpacity={1} fill="url(#colorRevenue)" />
                                    <Area type="monotone" dataKey="pending" name="Previsto" stroke="#3b82f6" strokeWidth={2} fillOpacity={1} fill="url(#colorPending)" />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </div>
            </Card>
        </div>
    );
};

export default Billing;
