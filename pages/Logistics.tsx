import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, MessageCircle, PackageCheck, Search, Send, Truck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, EmptyState, Input, PageHeader, Stat, StatusBadge, toast } from '../components/ui';
import { PickupManageModal } from '../components/logistics/PickupManageModal';
import { ShipmentModal } from '../components/logistics/ShipmentModal';
import { NotifyClient } from '../components/workshop/NotifyClient';
import { addressLine, fetchAllPickups, OPEN_PICKUP, PICKUP_LABEL, PICKUP_TONE, shipmentMessage, trackingLink } from '../lib/logistics';
import { trackingUrlFor } from '../lib/notifications';
import { cn } from '../lib/cn';
import { OrderStatus, type PickupRequest, type PickupStatus, type ServiceOrder } from '../types';

type Section = 'pickups' | 'shipments';
type PickupTab = 'requested' | 'scheduled' | 'collected' | 'done' | 'all';
type ShipTab = 'toSend' | 'sent';

const PICKUP_TABS: { id: PickupTab; label: string }[] = [
  { id: 'requested', label: 'Solicitadas' }, { id: 'scheduled', label: 'Agendadas' }, { id: 'collected', label: 'Em trânsito' },
  { id: 'done', label: 'Concluídas' }, { id: 'all', label: 'Todas' },
];
const brDate = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');

/** Logística: coletas pedidas pelos clientes e envio dos equipamentos prontos, com rastreio. */
const Logistics = () => {
  const { orders, clients, settings } = useApp();
  const [section, setSection] = useState<Section>('pickups');
  const [pickups, setPickups] = useState<PickupRequest[] | null>(null);
  const [pTab, setPTab] = useState<PickupTab>('requested');
  const [sTab, setSTab] = useState<ShipTab>('toSend');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [shipOrder, setShipOrder] = useState<ServiceOrder | null>(null);
  const [notifyOrder, setNotifyOrder] = useState<ServiceOrder | null>(null);
  // Cópia local das OS alteradas por aqui (o contexto só recarrega ao reabrir a tela).
  const [patched, setPatched] = useState<Record<string, ServiceOrder>>({});

  const load = useCallback(async () => {
    try { setPickups(await fetchAllPickups()); }
    catch { toast.error('Não foi possível carregar as coletas.'); setPickups([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const allOrders = useMemo(() => orders.map((o) => patched[o.id] ?? o), [orders, patched]);
  const clientOf = useCallback((o: ServiceOrder) => clients.find((c) => c.id === o.clientId), [clients]);

  const counts = useMemo(() => {
    const c: Record<PickupStatus, number> = { requested: 0, scheduled: 0, collected: 0, received: 0, cancelled: 0 };
    (pickups ?? []).forEach((p) => { c[p.status] += 1; });
    return c;
  }, [pickups]);

  const term = q.trim().toLowerCase();
  const shownPickups = useMemo(() => (pickups ?? [])
    .filter((p) => (pTab === 'all' ? true : pTab === 'done' ? p.status === 'received' || p.status === 'cancelled' : p.status === pTab))
    .filter((p) => !term || [p.code, p.model, p.serialNumber, p.contactName, p.contactPhone, p.city, p.trackingCode, p.orderId].some((v) => v?.toLowerCase().includes(term)))
    .sort((a, b) => (a.status === 'scheduled' && b.status === 'scheduled' ? (a.scheduledFor ?? '').localeCompare(b.scheduledFor ?? '') : a.createdAt < b.createdAt ? 1 : -1)),
  [pickups, pTab, term]);

  const readyToSend = useMemo(() => allOrders.filter((o) => !o.shippedAt && (o.status === OrderStatus.COMPLETED || o.status === OrderStatus.RETURN)), [allOrders]);
  const sent = useMemo(() => allOrders.filter((o) => !!o.shippedAt).sort((a, b) => (a.shippedAt! < b.shippedAt! ? 1 : -1)), [allOrders]);
  const shownOrders = useMemo(() => (sTab === 'toSend' ? readyToSend : sent)
    .filter((o) => !term || [o.id, o.model, o.serialNumber, clients.find((c) => c.id === o.clientId)?.name, o.shippingCode].some((v) => v?.toLowerCase().includes(term))),
  [sTab, readyToSend, sent, term, clients]);

  const openPickup = pickups?.find((p) => p.id === openId) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader title="Logística" description="Coletas pedidas pelos clientes e envio dos equipamentos prontos, com código de rastreio." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Coletas a agendar" value={counts.requested} icon={<Truck size={20} />} tone={counts.requested ? 'amber' : 'slate'} hint="pedidos novos dos clientes" />
        <Stat label="Em trânsito" value={counts.collected} icon={<Truck size={20} />} tone="blue" hint="a caminho da MCI" />
        <Stat label="Prontos para enviar" value={readyToSend.length} icon={<PackageCheck size={20} />} hint="sem envio registrado" />
        <Stat label="Enviados" value={sent.filter((o) => o.status !== OrderStatus.DELIVERED).length} icon={<Send size={20} />} tone="brand" hint="a caminho do cliente" />
      </div>

      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div role="tablist" aria-label="Área" className="inline-flex rounded-lg bg-surface-2 p-1">
              {([['pickups', 'Coletas (cliente → MCI)'], ['shipments', 'Envios (MCI → cliente)']] as const).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={section === id} onClick={() => { setSection(id); setQ(''); }}
                  className={cn('rounded-md px-3 py-1.5 text-sm font-medium transition-colors', section === id ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>{label}</button>
              ))}
            </div>
            <div className="relative min-w-[220px] flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <Input aria-label="Buscar" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)}
                placeholder={section === 'pickups' ? 'Buscar por código, cliente, modelo, cidade, rastreio…' : 'Buscar por OS, cliente, modelo, rastreio…'} />
            </div>
          </div>

          {section === 'pickups' ? (
            <>
              <div role="tablist" aria-label="Situação da coleta" className="flex flex-wrap gap-2">
                {PICKUP_TABS.map((t) => {
                  const n = t.id === 'all' ? pickups?.length : t.id === 'done' ? counts.received + counts.cancelled : counts[t.id as PickupStatus];
                  return (
                    <button key={t.id} role="tab" aria-selected={pTab === t.id} onClick={() => setPTab(t.id)}
                      className={cn('rounded-full border px-3 py-1 text-sm font-medium', pTab === t.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface text-ink-2 hover:border-brand-500')}>
                      {t.label} <span className="tabular-nums opacity-80">({n ?? 0})</span>
                    </button>
                  );
                })}
              </div>

              {pickups === null ? <p className="text-sm text-muted">Carregando…</p> : shownPickups.length === 0 ? (
                <EmptyState icon={<Truck size={24} aria-hidden />} title="Nenhuma coleta aqui" description="Quando um cliente pedir a coleta em “Minha conta”, ela aparece nesta lista." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wide text-muted">
                      <tr><th scope="col" className="pb-2 pr-3 font-semibold">Coleta</th><th scope="col" className="pb-2 pr-3 font-semibold">Cliente</th><th scope="col" className="pb-2 pr-3 font-semibold">Local</th><th scope="col" className="pb-2 pr-3 font-semibold">Situação</th><th scope="col" className="pb-2 pr-3 font-semibold">Data</th><th /></tr>
                    </thead>
                    <tbody className="divide-y divide-line/60">
                      {shownPickups.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 pr-3"><p className="font-mono text-xs text-ink">{p.code}</p><p className="text-ink-2">{p.model}</p><p className="text-xs text-muted">{p.packages} volume(s)</p></td>
                          <td className="py-3 pr-3"><p className="text-ink">{p.contactName}</p><p className="text-xs text-muted">{p.contactPhone}</p></td>
                          <td className="py-3 pr-3 text-ink-2" title={addressLine(p)}>{p.city}/{p.state}</td>
                          <td className="py-3 pr-3"><Badge tone={PICKUP_TONE[p.status]} dot>{PICKUP_LABEL[p.status]}</Badge>{p.trackingCode && <p className="mt-0.5 font-mono text-xs text-muted">{p.trackingCode}</p>}</td>
                          <td className="whitespace-nowrap py-3 pr-3 text-ink-2">{p.scheduledFor ? brDate(p.scheduledFor) : p.preferredDate ? <span title="Data preferida do cliente">{brDate(p.preferredDate)}*</span> : '—'}</td>
                          <td className="py-3 text-right"><Button size="sm" variant={OPEN_PICKUP.includes(p.status) ? 'primary' : 'secondary'} onClick={() => setOpenId(p.id)}>{OPEN_PICKUP.includes(p.status) ? 'Tratar' : 'Ver'}</Button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-muted">* data preferida pelo cliente, ainda não confirmada.</p>
                </div>
              )}
            </>
          ) : (
            <>
              <div role="tablist" aria-label="Envios" className="flex flex-wrap gap-2">
                {([['toSend', `Prontos para enviar (${readyToSend.length})`], ['sent', `Enviados (${sent.length})`]] as const).map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={sTab === id} onClick={() => setSTab(id)}
                    className={cn('rounded-full border px-3 py-1 text-sm font-medium', sTab === id ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface text-ink-2 hover:border-brand-500')}>{label}</button>
                ))}
              </div>

              {shownOrders.length === 0 ? (
                <EmptyState icon={<PackageCheck size={24} aria-hidden />} title={sTab === 'toSend' ? 'Nada para enviar' : 'Nenhum envio registrado'}
                  description={sTab === 'toSend' ? 'Equipamentos prontos (ou devolvidos sem reparo) aparecem aqui para você registrar o envio.' : 'Os envios registrados ficam aqui com o código de rastreio.'} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wide text-muted">
                      <tr><th scope="col" className="pb-2 pr-3 font-semibold">OS</th><th scope="col" className="pb-2 pr-3 font-semibold">Cliente</th><th scope="col" className="pb-2 pr-3 font-semibold">Situação da OS</th><th scope="col" className="pb-2 pr-3 font-semibold">Envio</th><th /></tr>
                    </thead>
                    <tbody className="divide-y divide-line/60">
                      {shownOrders.map((o) => {
                        const link = trackingLink({ carrier: o.shippingCarrier, code: o.shippingCode, url: o.shippingUrl });
                        return (
                          <tr key={o.id}>
                            <td className="py-3 pr-3"><p className="font-mono text-xs text-ink">{o.id}</p><p className="text-ink-2">{o.model}</p></td>
                            <td className="py-3 pr-3 text-ink">{clientOf(o)?.name ?? '—'}</td>
                            <td className="py-3 pr-3"><StatusBadge status={o.status} /></td>
                            <td className="py-3 pr-3">
                              {o.shippedAt ? (
                                <>
                                  <p className="text-ink-2">{o.shippingCarrier} · {new Date(o.shippedAt).toLocaleDateString('pt-BR')}</p>
                                  {o.shippingCode && <p className="font-mono text-xs text-muted">{o.shippingCode}</p>}
                                  {o.deliveryEta && <p className="text-xs text-muted">Previsão {brDate(o.deliveryEta)}</p>}
                                </>
                              ) : <span className="text-muted">Não enviado</span>}
                            </td>
                            <td className="py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                {o.shippedAt && <Button size="sm" variant="secondary" icon={<MessageCircle size={14} />} onClick={() => setNotifyOrder(o)}>Avisar</Button>}
                                {link && <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`Rastrear ${o.id}`} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-500/15"><ExternalLink size={14} aria-hidden />Rastrear</a>}
                                <Button size="sm" variant={o.shippedAt ? 'secondary' : 'primary'} onClick={() => setShipOrder(o)}>{o.shippedAt ? 'Editar' : 'Registrar envio'}</Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </CardBody>
      </Card>

      <PickupManageModal pickup={openPickup} onClose={() => setOpenId(null)} onSaved={load} orders={allOrders} />
      <ShipmentModal order={shipOrder} onClose={() => setShipOrder(null)} onSaved={(o) => { setPatched((m) => ({ ...m, [o.id]: o })); if (o.shippedAt) setNotifyOrder(o); }} />
      {notifyOrder && (
        <NotifyClient
          open onClose={() => setNotifyOrder(null)} order={notifyOrder} client={clientOf(notifyOrder)} settings={settings}
          message={shipmentMessage({
            nome: clientOf(notifyOrder)?.name, modelo: notifyOrder.model, os: notifyOrder.id, carrier: notifyOrder.shippingCarrier,
            code: notifyOrder.shippingCode, eta: notifyOrder.deliveryEta,
            trackLink: trackingLink({ carrier: notifyOrder.shippingCarrier, code: notifyOrder.shippingCode, url: notifyOrder.shippingUrl }),
            osLink: trackingUrlFor(window.location.origin, notifyOrder),
          })}
        />
      )}
    </div>
  );
};

export default Logistics;
