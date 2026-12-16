import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Copy, Edit2, History, MapPin, PackagePlus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Badge, Button, IconButton, ModalShell, toast, type Tone } from '../ui';
import { brl } from '../../lib/money';
import { formatNcm } from '../../lib/ncm';
import { fetchMovements } from '../../lib/workshop';
import { STOCK_REASON_LABEL, availabilityOf, reservationsOf, type StockLevel } from '../../lib/stock';
import { cn } from '../../lib/cn';
import { PartHero } from './PartPhoto';
import type { Client, Part, PurchaseOrder, ServiceOrder, StockMovement } from '../../types';

const LEVEL_TONE: Record<StockLevel, Tone> = { ok: 'success', low: 'warning', short: 'danger', out: 'danger' };
const LEVEL_LABEL: Record<StockLevel, string> = { ok: 'Normal', low: 'Estoque baixo', short: 'Reservas > saldo', out: 'Sem estoque' };
const LEVEL_HELP: Record<StockLevel, string> = {
  ok: 'Saldo confortável para as reservas e o estoque mínimo.',
  low: 'O disponível está no estoque mínimo ou abaixo dele.',
  short: 'As reservas em aberto passam do saldo físico: falta peça para atender tudo.',
  out: 'Não há saldo físico desta peça.',
};

const Field = ({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) => (
  <div className="min-w-0">
    <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
    <dd className={cn('mt-0.5 break-words text-sm text-ink', mono && 'font-mono text-[13px]')}>{children}</dd>
  </div>
);

const Empty = () => <span className="text-muted">—</span>;

const Tile = ({ label, value, tone }: { label: string; value: number; tone?: 'red' }) => (
  <div className="rounded-lg border border-line bg-surface-2 px-3 py-3 text-center">
    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
    <p className={cn('mt-1 text-2xl font-bold tabular-nums', tone === 'red' ? 'text-red-600' : 'text-ink')}>{value}</p>
  </div>
);

const CopyCode = ({ value, label }: { value: string; label: string }) => (
  <span className="inline-flex items-center gap-1.5">
    {value}
    <button
      type="button" aria-label={`Copiar ${label}`} title={`Copiar ${label}`}
      onClick={() => { navigator.clipboard?.writeText(value).then(() => toast.success(`${label} copiado.`), () => toast.error('Não foi possível copiar.')); }}
      className="rounded p-0.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
    >
      <Copy size={13} aria-hidden />
    </button>
  </span>
);

const fmtDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

interface Props {
  part: Part;
  reserved: Map<string, number>;
  orders: ServiceOrder[];
  purchaseOrders: PurchaseOrder[];
  clients: Client[];
  canAdjust: boolean;
  canReceive: boolean;
  canDelete: boolean;
  /** Falso para quem só vê o estoque (almoxarife): mostra o número da OS, sem link nem cliente. */
  canOpenDocs?: boolean;
  /** Troca a foto do produto; sem isto, não há botão de câmera. */
  onPhoto?: (file: File) => Promise<unknown>;
  onClose: () => void;
  onEdit: (p: Part) => void;
  onAdjust: (p: Part) => void;
  onMovements: (p: Part) => void;
  onDelete: (p: Part) => void;
}

/** Ficha da peça: identificação, saldo, reservas (de onde vêm) e últimas movimentações. */
export const PartDetailDrawer = ({ part, reserved, orders, purchaseOrders, clients, canAdjust, canReceive, canDelete, canOpenDocs = true, onPhoto, onClose, onEdit, onAdjust, onMovements, onDelete }: Props) => {
  const [photoBusy, setPhotoBusy] = useState(false);
  const a = availabilityOf(part, reserved);
  const reservations = useMemo(() => reservationsOf(part.id, orders, purchaseOrders), [part.id, orders, purchaseOrders]);
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? '—';

  const [moves, setMoves] = useState<StockMovement[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setMoves(null);
    setFailed(false);
    fetchMovements(part.id).then((r) => !cancelled && setMoves(r)).catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [part.id, part.quantity]);

  const cost = Number(part.cost) || 0;
  const margin = cost > 0 && part.price > 0 ? ((part.price - cost) / part.price) * 100 : null;
  // Barra: disponível em relação a 2× o mínimo (o ponto de reposição sugerido).
  const target = Math.max(1, (Number(part.minStock) || 0) * 2);
  const pct = Math.max(0, Math.min(100, (a.available / target) * 100));
  const barTone = a.level === 'ok' ? 'bg-green-500' : a.level === 'low' ? 'bg-amber-500' : 'bg-red-500';

  return (
    <ModalShell onClose={onClose} label={`Ficha da peça ${part.name}`}>
      <div className="relative ml-auto flex h-full max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <IconButton label="Fechar" size="sm" className="absolute right-3 top-3 z-10 bg-surface/90 shadow-md backdrop-blur" onClick={onClose}><X size={18} /></IconButton>

        <div className="flex-1 overflow-y-auto">
          {/* Foto em destaque + identificação do produto */}
          <PartHero
            url={part.imageUrl} name={part.name} busy={photoBusy}
            onFile={onPhoto ? async (f) => { setPhotoBusy(true); try { await onPhoto(f); } finally { setPhotoBusy(false); } } : undefined}
          />
          <header className="border-b border-line px-5 pb-5 pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {[part.manufacturer, part.category].filter(Boolean).join(' · ') || 'Ficha da peça'}
            </p>
            <div className="mt-1 flex items-start justify-between gap-4">
              <h2 className="min-w-0 text-xl font-bold leading-snug text-ink">{part.name}</h2>
              <p className="shrink-0 text-right">
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted">Preço</span>
                <span className="text-xl font-bold tabular-nums text-ink">{brl(part.price)}</span>
              </p>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge tone={LEVEL_TONE[a.level]} dot>{LEVEL_LABEL[a.level]} · {a.available} disp.</Badge>
              <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-0.5 font-mono text-xs text-ink-2">SKU {part.code}</span>
              {part.location && <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-2"><MapPin size={12} className="text-muted" aria-hidden />{part.location}</span>}
            </div>
          </header>

          <div className="space-y-6 p-5">
          {/* Estoque */}
          <section aria-labelledby="pd-stock">
            <h3 id="pd-stock" className="mb-3 text-sm font-semibold text-ink">Estoque</h3>
            <div className="grid grid-cols-3 gap-3">
              <Tile label="Saldo físico" value={a.quantity} tone={a.quantity <= 0 ? 'red' : undefined} />
              <Tile label="Reservado" value={a.reserved} />
              <Tile label="Disponível" value={a.available} tone={a.available < 0 ? 'red' : undefined} />
            </div>
            <div className="mt-4">
              <div className="mb-1 flex items-center justify-between text-xs text-muted">
                <span>Disponível × reposição (2× o mínimo)</span>
                <span className="tabular-nums">mínimo {part.minStock || 0} un</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`Disponível ${a.available} de ${target} un de referência`}>
                <div className={cn('h-full rounded-full transition-all', barTone)} style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-2">
                <AlertCircle size={14} className="mt-px shrink-0 text-muted" aria-hidden />
                <span>{LEVEL_HELP[a.level]}{a.reorder > 0 && <> Sugestão de compra: <strong className="tabular-nums">{a.reorder} un</strong>.</>}</span>
              </p>
            </div>
          </section>

          {/* Identificação */}
          <section aria-labelledby="pd-id">
            <h3 id="pd-id" className="mb-3 text-sm font-semibold text-ink">Identificação</h3>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-line p-4">
              <Field label="SKU interno" mono><CopyCode value={part.code} label="SKU interno" /></Field>
              <Field label="SKU do fabricante" mono>{part.skuManufacturer ? <CopyCode value={part.skuManufacturer} label="SKU do fabricante" /> : <Empty />}</Field>
              <Field label="NCM" mono>{part.ncm ? formatNcm(part.ncm) : <Empty />}</Field>
              <Field label="Localização">{part.location ? <span className="inline-flex items-center gap-1"><MapPin size={13} className="text-muted" aria-hidden />{part.location}</span> : <Empty />}</Field>
              <Field label="Marca">{part.manufacturer || <Empty />}</Field>
              <Field label="Unidades por pacote">{part.unitsPerPackage && part.unitsPerPackage > 1 ? part.unitsPerPackage : '1'}</Field>
            </dl>
          </section>

          {/* Valores */}
          <section aria-labelledby="pd-price">
            <h3 id="pd-price" className="mb-3 text-sm font-semibold text-ink">Valores</h3>
            <dl className="grid grid-cols-3 gap-x-6 gap-y-4 rounded-xl border border-line p-4">
              <Field label="Preço de venda"><span className="text-base font-bold tabular-nums">{brl(part.price)}</span></Field>
              <Field label="Custo médio">{cost > 0 ? <span className="tabular-nums">{brl(cost)}</span> : <span className="text-muted">sem entradas</span>}</Field>
              <Field label="Margem">{margin === null ? <Empty /> : <span className={cn('font-semibold tabular-nums', margin < 0 && 'text-red-600')}>{margin.toFixed(1).replace('.', ',')}%</span>}</Field>
            </dl>
          </section>

          {/* Reservas */}
          <section aria-labelledby="pd-res">
            <h3 id="pd-res" className="mb-3 text-sm font-semibold text-ink">Reservas em aberto <span className="font-normal text-muted">({reservations.length})</span></h3>
            {reservations.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-muted">Nenhuma OS ou venda está segurando esta peça.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {reservations.map((r) => (
                  <li key={`${r.kind}-${r.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">
                        {!canOpenDocs
                          ? (r.kind === 'os' ? r.id : `Venda ${r.id.length > 14 ? r.id.slice(0, 8) : r.id}`)
                          : r.kind === 'os'
                            ? <Link to={`/bench?os=${encodeURIComponent(r.id)}`} onClick={onClose} className="hover:underline">{r.id}</Link>
                            : <Link to="/purchase-orders" onClick={onClose} className="hover:underline">Venda {r.id.length > 14 ? r.id.slice(0, 8) : r.id}</Link>}
                      </p>
                      <p className="truncate text-xs text-muted">{canOpenDocs ? `${clientName(r.clientId)} · ` : ''}{r.status}</p>
                    </div>
                    <span className="shrink-0 rounded-md bg-surface-2 px-2 py-0.5 text-sm font-bold tabular-nums text-ink">{r.qty} un</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Movimentações */}
          <section aria-labelledby="pd-mov">
            <div className="mb-3 flex items-center justify-between">
              <h3 id="pd-mov" className="text-sm font-semibold text-ink">Últimas movimentações</h3>
              <button type="button" onClick={() => onMovements(part)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
                <History size={13} aria-hidden /> Ver extrato completo
              </button>
            </div>
            {failed && <p className="text-sm text-red-600">Não foi possível carregar as movimentações.</p>}
            {!failed && moves === null && <p className="text-sm text-muted">Carregando…</p>}
            {moves?.length === 0 && <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-muted">Nenhuma movimentação registrada ainda.</p>}
            {moves && moves.length > 0 && (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {moves.slice(0, 6).map((m) => (
                  <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className={cn('w-10 shrink-0 text-right font-bold tabular-nums', m.delta > 0 ? 'text-green-700 dark:text-green-400' : 'text-red-600')}>{m.delta > 0 ? `+${m.delta}` : m.delta}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{STOCK_REASON_LABEL[m.reason] ?? m.reason}</p>
                      <p className="truncate text-xs text-muted">{[m.refId, m.note, m.actorName].filter(Boolean).join(' · ') || '—'}</p>
                    </div>
                    <div className="shrink-0 text-right text-xs text-muted">
                      <p>{fmtDate(m.createdAt)}</p>
                      <p className="tabular-nums">saldo {m.balanceAfter}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          </div>
        </div>

        {/* Ações */}
        <footer className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-2 px-5 py-3">
          {canAdjust && <Button variant="secondary" size="sm" icon={<SlidersHorizontal size={14} />} onClick={() => onAdjust(part)}>Ajustar saldo</Button>}
          {canReceive && (
            <Link to="/receiving" onClick={onClose} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold text-ink shadow-sm transition-colors hover:bg-surface-2">
              <PackagePlus size={14} aria-hidden /> Receber
            </Link>
          )}
          {canDelete && <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} className="hover:!text-red-600" onClick={() => onDelete(part)}>Excluir</Button>}
          <Button size="sm" icon={<Edit2 size={14} />} className="ml-auto" onClick={() => onEdit(part)}>Editar peça</Button>
        </footer>
      </div>
    </ModalShell>
  );
};

