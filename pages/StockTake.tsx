import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, ClipboardCheck, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, EmptyState, Input, Select, confirmAction, toast } from '../components/ui';
import { PartPhotoActions, PartThumb } from '../components/inventory/PartPhoto';
import { LocationSelect } from '../components/inventory/LocationSelect';
import { describeLocationFilter, matchesLocation, sortByLocation } from '../lib/stockLocations';
import { applyStockCount } from '../lib/workshop';
import { isRealPhoto } from '../lib/partPhotos';
import { can } from '../lib/permissions';
import { cn } from '../lib/cn';
import {
  TAKE_FILTER_LABEL, divergences, isDiff, loadDraft, parseCount, saveDraft, takeList, takeProgress,
  type Counts, type TakeFilter,
} from '../lib/stockTake';
import type { Part } from '../types';

const PAGE = 30;

const PartRow = ({
  part, counted, canCount, canPhoto, busy, onCount, onPhoto, onRemovePhoto,
}: {
  part: Part; counted: number | undefined; canCount: boolean; canPhoto: boolean; busy: boolean;
  onCount: (raw: string) => void; onPhoto: (f: File) => void; onRemovePhoto: () => void;
}) => {
  const diff = counted !== undefined && counted !== Number(part.quantity);
  const has = isRealPhoto(part.imageUrl);
  return (
    <li className={cn('rounded-2xl border bg-surface p-4 shadow-card', diff ? 'border-amber-400' : counted !== undefined ? 'border-green-500/50' : 'border-line')}>
      <div className="flex gap-3">
        <PartThumb url={part.imageUrl} big className="h-20 w-20 rounded-xl border border-line" />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-base font-semibold leading-snug text-ink">{part.name}</h2>
          <p className="mt-0.5 font-mono text-xs text-ink-2">{part.code}</p>
          <p className="text-xs text-muted">
            {part.skuManufacturer && <>Fab. <span className="font-mono">{part.skuManufacturer}</span> · </>}
            {part.location ? <>Local {part.location}</> : 'Sem local'}
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        {canCount && (
          <div className="flex items-end gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">No sistema</p>
              <p className="text-2xl font-bold tabular-nums text-ink">{Number(part.quantity)}</p>
            </div>
            <label className="block w-28">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">Contado</span>
              <Input
                inputMode="numeric" pattern="[0-9]*" aria-label={`Quantidade contada de ${part.name}`}
                value={counted ?? ''} onChange={(e) => onCount(e.target.value)} placeholder="—"
                className={cn('h-12 text-center text-xl font-bold tabular-nums', diff && 'border-amber-500')}
              />
            </label>
            {counted !== undefined && (
              diff
                ? <Badge tone="warning">{counted - Number(part.quantity) > 0 ? '+' : ''}{counted - Number(part.quantity)}</Badge>
                : <Badge tone="success" dot>Confere</Badge>
            )}
          </div>
        )}
        {canPhoto && (
          <PartPhotoActions size="md" busy={busy} hasPhoto={has} onFile={onPhoto} onRemove={onRemovePhoto} />
        )}
      </div>
    </li>
  );
};

/** Inventário no celular: contar o saldo e fotografar o produto, peça por peça. */
const StockTake = () => {
  const { user, parts, setPartPhoto, clearPartPhoto, refreshParts } = useApp();
  const canCount = can(user, 'inventory.adjust');
  const canPhoto = can(user, 'inventory.photo');

  const [counts, setCounts] = useState<Counts>(() => loadDraft());
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<TakeFilter>('all');
  const [location, setLocation] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => { saveDraft(counts); }, [counts]);
  useEffect(() => { setShown(PAGE); }, [q, filter, location]);

  const progress = useMemo(() => takeProgress(parts, counts), [parts, counts]);
  // Na ordem das prateleiras (A1-02, A1-03, A2-01...), para quem conta ir andando sem voltar.
  const list = useMemo(() => sortByLocation(takeList(parts, counts, { q, filter, location })), [parts, counts, q, filter, location]);
  const inLocation = useMemo(() => parts.filter((p) => matchesLocation(p, location)), [parts, location]);
  const here = useMemo(() => takeProgress(inLocation, counts), [inLocation, counts]);
  const diffs = useMemo(() => divergences(parts, counts), [parts, counts]);

  const setCount = (id: string, raw: string) =>
    setCounts((c) => {
      const next = { ...c };
      const n = parseCount(raw);
      if (n === undefined) delete next[id]; else next[id] = n;
      return next;
    });

  const photo = async (p: Part, file: File) => {
    setBusyId(p.id);
    const url = await setPartPhoto(p.id, file);
    setBusyId(null);
    if (url) toast.success('Foto salva.');
  };

  const apply = async () => {
    if (diffs.length === 0) { toast.info?.('Nenhuma diferença para ajustar.'); return; }
    const ok = await confirmAction({
      message: `Ajustar o saldo de ${diffs.length} peça(s) para o que foi contado? Cada ajuste fica no extrato da peça.`,
      confirmLabel: 'Aplicar contagem',
    });
    if (!ok) return;
    setApplying(true);
    try {
      const n = await applyStockCount(diffs.map((d) => ({ partId: d.part.id, counted: d.counted })), 'Inventário no celular');
      toast.success(`${n} peça(s) ajustada(s).`);
      setCounts({});
      await refreshParts();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível aplicar a contagem.');
    } finally { setApplying(false); }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-28">
      <div>
        <Link to="/inventory" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink">
          <ArrowLeft size={16} aria-hidden /> Estoque
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink">Inventário no celular</h1>
        <p className="text-sm text-muted">
          {canCount ? 'Conte cada peça e fotografe o produto. ' : 'Fotografe cada produto. '}
          As fotos são reduzidas no aparelho para economizar espaço.
        </p>
      </div>

      <div className="grid auto-cols-fr grid-flow-col gap-2 text-center">
        {[
          ...(canCount ? [{ label: 'Contadas', value: `${progress.counted}/${progress.total}` }] : []),
          { label: 'Com foto', value: `${progress.withPhoto}/${progress.total}` },
          ...(canCount ? [{ label: 'Diferenças', value: String(progress.diffs) }] : []),
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-line bg-surface px-2 py-2.5">
            <p className="text-xl font-bold tabular-nums text-ink">{s.value}</p>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="z-10 -mx-1 space-y-2 bg-canvas/95 px-1 py-2 backdrop-blur sm:sticky sm:top-0">
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, SKU ou local…" aria-label="Buscar peça" className="h-12 pl-10 text-base" />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div role="radiogroup" aria-label="Filtro" className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {(Object.keys(TAKE_FILTER_LABEL) as TakeFilter[])
              .filter((f) => canCount || f === 'all' || f === 'nophoto')
              .map((f) => (
                <button
                  key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}
                  className={cn('shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                    filter === f ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-2')}
                >
                  {TAKE_FILTER_LABEL[f]}
                </button>
              ))}
          </div>
          <div className="w-full shrink-0 sm:w-56">
            <LocationSelect parts={parts} value={location} onChange={setLocation} counted={canCount ? (id) => counts[id] !== undefined : undefined} />
          </div>
        </div>
        {location && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-2" aria-live="polite">
            <span className="font-semibold">{describeLocationFilter(location)}</span>
            <span>·</span>
            <span>{canCount ? `${here.counted} de ${here.total} contadas` : `${here.total} peças`}</span>
            {canCount && here.total > 0 && here.counted === here.total && <Badge tone="success">Local completo</Badge>}
            <button type="button" onClick={() => setLocation('')} className="ml-auto text-sm font-medium text-brand-700 hover:underline">Limpar local</button>
          </p>
        )}
      </div>

      {list.length === 0 ? (
        <EmptyState icon={<ClipboardCheck size={28} />} title="Nenhuma peça neste filtro" description="Mude a busca ou o filtro para ver mais peças." />
      ) : (
        <>
          <ul className="space-y-3">
            {list.slice(0, shown).map((p) => (
              <PartRow
                key={p.id} part={p} counted={counts[p.id]} canCount={canCount} canPhoto={canPhoto} busy={busyId === p.id}
                onCount={(raw) => setCount(p.id, raw)} onPhoto={(f) => void photo(p, f)}
                onRemovePhoto={() => void clearPartPhoto(p.id)}
              />
            ))}
          </ul>
          {list.length > shown && (
            <Button variant="secondary" className="w-full" onClick={() => setShown((n) => n + PAGE)}>
              Mostrar mais ({list.length - shown} restantes)
            </Button>
          )}
        </>
      )}

      {canCount && progress.counted > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <p className="text-sm text-ink-2">
              <b className="text-ink">{progress.counted}</b> contada(s) · <b className={diffs.length ? 'text-amber-600' : 'text-ink'}>{diffs.length}</b> com diferença
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={async () => { if (await confirmAction({ message: 'Descartar toda a contagem digitada?', danger: true, confirmLabel: 'Descartar' })) setCounts({}); }}>Limpar</Button>
              <Button className="whitespace-nowrap" icon={<Check size={16} />} loading={applying} disabled={diffs.length === 0} onClick={apply}>Aplicar ({diffs.length})</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StockTake;
