import React, { useCallback, useEffect, useState } from 'react';
import { HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Select, confirmAction, toast } from '../ui';
import { formatBytes } from '../../lib/image';
import {
  BUCKET_LABEL, FREE_DB_BYTES, FREE_FILES_BYTES, fetchStorageUsage, filesTotal, previewOldPhotos, purgeOldPhotos, usageTone,
  type OldPhotos, type StorageUsage, type UsageTone,
} from '../../lib/storageUsage';
import { cn } from '../../lib/cn';

const BAR: Record<UsageTone, string> = { ok: 'bg-green-500', warn: 'bg-amber-500', danger: 'bg-red-500' };

const Meter = ({ label, used, limit }: { label: string; used: number; limit: number }) => {
  const pct = Math.min(100, (used / limit) * 100);
  const tone = usageTone(used, limit);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-ink">{label}</span>
        <span className="tabular-nums text-ink-2"><b className="font-semibold text-ink">{formatBytes(used)}</b> de {formatBytes(limit)} · {pct.toFixed(pct < 10 ? 1 : 0).replace('.', ',')}%</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${label}: ${pct.toFixed(0)}% usado`}>
        <div className={cn('h-full rounded-full transition-all', BAR[tone])} style={{ width: `${Math.max(1, pct)}%` }} />
      </div>
    </div>
  );
};

/** Espaço usado do plano grátis (banco e arquivos) e limpeza de fotos de OS entregues há muito tempo. */
export const StorageUsageCard = () => {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState('');
  const [days, setDays] = useState(180);
  const [old, setOld] = useState<OldPhotos | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try { setUsage(await fetchStorageUsage()); } catch (e: any) { setError(e?.message || 'Não foi possível medir o espaço.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setOld(null);
    let cancelled = false;
    previewOldPhotos(days).then((o) => !cancelled && setOld(o)).catch(() => !cancelled && setOld(null));
    return () => { cancelled = true; };
  }, [days]);

  const clean = async () => {
    if (!old || old.count === 0) return;
    const yes = await confirmAction({
      message: `Apagar ${old.count} foto(s) (${formatBytes(old.bytes)}) de OS entregues há mais de ${days} dias? As OS continuam; só as fotos somem e não dá para recuperar.`,
      danger: true, confirmLabel: 'Apagar fotos',
    });
    if (!yes) return;
    setBusy(true);
    try {
      const n = await purgeOldPhotos(days, old.paths);
      toast.success(`${n} foto(s) apagada(s).`);
      await load();
      setOld(await previewOldPhotos(days));
    } catch (e: any) { toast.error(e?.message || 'Não foi possível apagar as fotos.'); } finally { setBusy(false); }
  };

  const files = usage ? filesTotal(usage) : 0;
  const worst = usage ? [usageTone(usage.dbBytes, FREE_DB_BYTES), usageTone(files, FREE_FILES_BYTES)] : [];
  return (
    <Card className="mb-6">
      <CardHeader
        title="Espaço usado (plano grátis do Supabase)"
        description="Banco: 500 MB · Arquivos: 1 GB. As fotos são reduzidas no aparelho para durar mais."
        action={
          <div className="flex items-center gap-2">
            {usage && <Badge tone={worst.includes('danger') ? 'danger' : worst.includes('warn') ? 'warning' : 'success'} dot>{worst.includes('danger') ? 'Quase cheio' : worst.includes('warn') ? 'Atenção' : 'Tranquilo'}</Badge>}
            <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} onClick={load}>Atualizar</Button>
          </div>
        }
      />
      <CardBody className="space-y-5">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!usage && !error && <p className="text-sm text-muted">Medindo…</p>}
        {usage && (
          <>
            <div className="grid gap-5 lg:grid-cols-2">
              <Meter label="Banco de dados" used={usage.dbBytes} limit={FREE_DB_BYTES} />
              <Meter label="Arquivos (fotos e documentos)" used={files} limit={FREE_FILES_BYTES} />
            </div>
            <ul className="divide-y divide-line rounded-lg border border-line text-sm">
              {usage.buckets.map((b) => (
                <li key={b.bucket} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="flex items-center gap-2 text-ink"><HardDrive size={14} className="text-muted" aria-hidden /> {BUCKET_LABEL[b.bucket] ?? b.bucket}</span>
                  <span className="tabular-nums text-ink-2">{b.files} arquivo(s) · <b className="text-ink">{formatBytes(b.bytes)}</b></span>
                </li>
              ))}
              {usage.buckets.length === 0 && <li className="px-3 py-3 text-muted">Nenhum arquivo guardado ainda.</li>}
            </ul>
            <p className="text-xs text-muted">
              Miniaturas das fotos no banco: {usage.photoRows} foto(s) · {formatBytes(usage.photoThumbBytes)}.
            </p>
          </>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <span className="text-sm text-ink-2">Liberar espaço: fotos de OS entregues há mais de</span>
          <div className="w-32">
            <Select aria-label="Dias" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[60, 90, 180, 365].map((d) => <option key={d} value={d}>{d} dias</option>)}
            </Select>
          </div>
          <span className="text-sm text-muted">{old ? (old.count ? `${old.count} foto(s) · ${formatBytes(old.bytes)}` : 'nada para apagar') : '…'}</span>
          <Button variant="danger" size="sm" icon={<Trash2 size={14} />} loading={busy} disabled={!old || old.count === 0} onClick={clean} className="ml-auto">Apagar fotos antigas</Button>
        </div>
      </CardBody>
    </Card>
  );
};
