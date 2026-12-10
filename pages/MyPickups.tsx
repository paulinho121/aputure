import React, { useCallback, useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Copy, ExternalLink, MapPin, Package, Truck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, EmptyState, confirmAction, toast } from '../components/ui';
import { CustomerShell } from '../components/warranty/CustomerShell';
import { PickupRequestModal } from '../components/logistics/PickupRequestModal';
import { PickupTimeline } from '../components/logistics/PickupTimeline';
import { addressLine, canCancelPickup, cancelMyPickup, fetchMyPickups, fetchPickupEvents, PICKUP_LABEL, PICKUP_TONE, trackingLink } from '../lib/logistics';
import { fetchMyRegistrations, fmtDate } from '../lib/warranty';
import type { PickupEvent, PickupRequest, ProductRegistration } from '../types';

const PickupCard = ({ p, events, onCancel }: { p: PickupRequest; events: PickupEvent[]; onCancel: () => void }) => {
  const link = trackingLink({ carrier: p.carrier, code: p.trackingCode, url: p.trackingUrl });
  const copy = async () => {
    try { await navigator.clipboard.writeText(p.trackingCode ?? ''); toast.success('Código copiado.'); }
    catch { toast.error('Não foi possível copiar.'); }
  };
  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-semibold">{p.brand ? `${p.brand} ` : ''}{p.model}</h2>
            <p className="font-mono text-xs text-muted">{p.code}{p.serialNumber ? ` · série ${p.serialNumber}` : ''}</p>
          </div>
          <Badge tone={PICKUP_TONE[p.status]} dot>{PICKUP_LABEL[p.status]}</Badge>
        </div>

        {p.status === 'cancelled'
          ? <p className="text-sm text-ink-2">Coleta cancelada{p.cancelReason ? `: ${p.cancelReason}` : '.'}</p>
          : <PickupTimeline status={p.status} events={events} />}

        {p.status === 'requested' && <p className="text-sm text-ink-2">Recebemos o seu pedido. A assistência vai confirmar a data da coleta{p.preferredDate ? ` (você sugeriu ${fmtDate(p.preferredDate)})` : ''}.</p>}
        {p.status === 'scheduled' && (
          <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900 dark:bg-brand-500/15 dark:text-brand-100">
            <Truck size={14} className="mr-1 inline" aria-hidden /> Coleta agendada para <b>{fmtDate(p.scheduledFor)}</b>{p.carrier ? ` · ${p.carrier}` : ''}. Deixe o equipamento embalado.
          </p>
        )}
        {p.status === 'received' && <p className="text-sm text-ink-2">Recebemos o equipamento{p.orderId ? <> e abrimos a <b className="font-mono">{p.orderId}</b></> : ''}. Você receberá o orçamento para autorizar.</p>}

        {(p.status === 'collected' || p.trackingCode) && p.status !== 'cancelled' && (
          <div className="rounded-lg border border-line bg-surface-2/60 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Rastreio {p.carrier ? `· ${p.carrier}` : ''}</p>
            {p.trackingCode
              ? <p className="mt-1 font-mono text-base font-semibold">{p.trackingCode}</p>
              : <p className="mt-1 text-sm text-ink-2">O código de rastreio será informado em breve.</p>}
            {p.trackingCode && (
              <div className="mt-2 flex flex-wrap gap-2">
                {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700"><ExternalLink size={14} aria-hidden /> Rastrear</a>}
                <Button size="sm" variant="secondary" icon={<Copy size={14} />} onClick={copy}>Copiar código</Button>
              </div>
            )}
          </div>
        )}

        <dl className="grid gap-x-4 gap-y-1 text-xs text-muted sm:grid-cols-2">
          <div className="sm:col-span-2"><dt className="inline"><MapPin size={12} className="mr-1 inline" aria-hidden />Endereço: </dt><dd className="inline text-ink-2">{addressLine(p)}</dd></div>
          <div><dt className="inline">Volumes: </dt><dd className="inline text-ink-2">{p.packages}</dd></div>
          <div><dt className="inline">Pedido em: </dt><dd className="inline text-ink-2">{new Date(p.createdAt).toLocaleDateString('pt-BR')}</dd></div>
        </dl>

        {canCancelPickup(p.status) && (
          <div className="border-t border-line pt-3"><Button variant="ghost" size="sm" onClick={onCancel}>Cancelar coleta</Button></div>
        )}
      </CardBody>
    </Card>
  );
};

/** Área do cliente: pedir a coleta do equipamento e acompanhar até chegar na MCI. */
const MyPickups = () => {
  const { user, authLoading } = useApp();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<PickupRequest[] | null>(null);
  const [events, setEvents] = useState<PickupEvent[]>([]);
  const [products, setProducts] = useState<ProductRegistration[]>([]);
  const [open, setOpen] = useState(false);
  const [productId, setProductId] = useState<string | undefined>();

  const userId = user?.id;
  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const rows = await fetchMyPickups(userId);
      setItems(rows);
      setEvents(await fetchPickupEvents(rows.map((r) => r.id)));
    } catch { toast.error('Não foi possível carregar suas coletas.'); setItems([]); }
  }, [userId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!userId) return;
    fetchMyRegistrations(userId).then((r) => setProducts(r.filter((x) => x.status !== 'rejected'))).catch(() => {});
  }, [userId]);

  // Vindo de "Meus produtos > Solicitar coleta": abre o pedido já com o produto escolhido.
  useEffect(() => {
    const pid = params.get('produto');
    if (!pid || products.length === 0) return;
    setProductId(pid); setOpen(true);
    params.delete('produto'); setParams(params, { replace: true });
  }, [params, products]); // eslint-disable-line react-hooks/exhaustive-deps

  if (authLoading) return null;
  if (!user) return <Navigate to="/conta/entrar" replace />;

  const cancel = async (p: PickupRequest) => {
    if (!(await confirmAction({ title: 'Cancelar coleta', message: `Cancelar a coleta ${p.code} (${p.model})?`, danger: true, confirmLabel: 'Cancelar coleta' }))) return;
    try { await cancelMyPickup(p.id); toast.success('Coleta cancelada.'); await load(); }
    catch (err: any) { toast.error(err?.message || 'Não foi possível cancelar.'); }
  };

  const openNew = () => { setProductId(undefined); setOpen(true); };

  return (
    <CustomerShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Minhas coletas</h1>
          <p className="text-sm text-muted">Peça a coleta do seu equipamento e acompanhe até a chegada na assistência.</p>
        </div>
        <Button icon={<Truck size={16} />} onClick={openNew}>Solicitar coleta</Button>
      </div>

      {items === null ? <p className="text-sm text-muted">Carregando…</p> : items.length === 0 ? (
        <Card><EmptyState
          icon={<Package size={24} aria-hidden />} title="Nenhuma coleta ainda"
          description="Peça a coleta e a assistência busca o equipamento no seu endereço."
          action={<Button icon={<Truck size={16} />} onClick={openNew}>Solicitar a primeira coleta</Button>}
        /></Card>
      ) : (
        <div className="space-y-4">
          {items.map((p) => <PickupCard key={p.id} p={p} events={events.filter((e) => e.pickupId === p.id)} onCancel={() => cancel(p)} />)}
        </div>
      )}

      <PickupRequestModal open={open} onClose={() => setOpen(false)} userId={user.id} products={products} previous={items ?? []} initialProductId={productId} onDone={load} />
    </CustomerShell>
  );
};

export default MyPickups;
