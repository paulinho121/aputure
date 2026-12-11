import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2, CircleDot, FilePlus2, MessageSquareText, Package, Pencil, RotateCcw, Send, Trash2, ListChecks, Timer, Camera, PenLine,
} from 'lucide-react';
import { Button, Textarea, toast } from '../ui';
import { addNote, fetchEvents } from '../../lib/workshop';
import { cn } from '../../lib/cn';
import type { OrderEvent } from '../../types';

const ICONS: Record<string, { icon: React.ElementType; tone: string }> = {
  created: { icon: FilePlus2, tone: 'text-brand-600 bg-brand-50 dark:bg-brand-500/15' },
  status: { icon: CircleDot, tone: 'text-blue-600 bg-blue-50 dark:bg-blue-500/15' },
  edited: { icon: Pencil, tone: 'text-ink-2 bg-surface-2' },
  items: { icon: Package, tone: 'text-ink-2 bg-surface-2' },
  step: { icon: CheckCircle2, tone: 'text-green-600 bg-green-50 dark:bg-green-500/15' },
  steps: { icon: ListChecks, tone: 'text-brand-600 bg-brand-50 dark:bg-brand-500/15' },
  stock: { icon: Package, tone: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15' },
  deleted: { icon: Trash2, tone: 'text-red-600 bg-red-50 dark:bg-red-500/15' },
  note: { icon: MessageSquareText, tone: 'text-amber-700 bg-amber-50 dark:bg-amber-500/15' },
  notified: { icon: Send, tone: 'text-green-600 bg-green-50 dark:bg-green-500/15' },
  work: { icon: Timer, tone: 'text-brand-600 bg-brand-50 dark:bg-brand-500/15' },
  signature: { icon: PenLine, tone: 'text-brand-600 bg-brand-50 dark:bg-brand-500/15' },
  photo: { icon: Camera, tone: 'text-ink-2 bg-surface-2' },
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Histórico completo do documento (quem fez o quê e quando). Os eventos vêm de
 * gatilhos do banco e não podem ser editados; o técnico só acrescenta anotações.
 */
export const OrderTimeline = ({
  orderType = 'service',
  orderId,
  refreshKey = 0,
  allowNote = true,
}: {
  orderType?: 'service' | 'purchase';
  orderId: string;
  refreshKey?: number;
  allowNote?: boolean;
}) => {
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setEvents(await fetchEvents(orderType, orderId));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [orderType, orderId]);

  useEffect(() => {
    setEvents(null);
    void load();
  }, [load, refreshKey]);

  const submit = async () => {
    const text = note.trim();
    if (!text) return;
    setSaving(true);
    try {
      await addNote(orderType, orderId, text);
      setNote('');
      await load();
    } catch (err: any) {
      toast.error('Não foi possível salvar a anotação: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {allowNote && (
        <div className="mb-4 flex items-start gap-2">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit(); }}
            rows={2}
            maxLength={2000}
            placeholder="Anotação interna (ex.: cliente pediu urgência, peça chega quinta)…"
            aria-label="Nova anotação"
            className="min-h-0 flex-1 py-2"
          />
          <Button size="md" variant="secondary" onClick={submit} loading={saving} disabled={!note.trim()}>
            Anotar
          </Button>
        </div>
      )}

      {failed && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10">
          Não foi possível carregar o histórico.{' '}
          <button className="font-semibold underline" onClick={load}>Tentar de novo</button>
        </p>
      )}
      {!failed && events === null && <p className="text-sm text-muted">Carregando histórico…</p>}
      {events?.length === 0 && <p className="text-sm text-muted">Nenhum registro ainda.</p>}

      <ol className="relative space-y-0.5" aria-label="Histórico">
        {events?.map((e, i) => {
          const meta = ICONS[e.kind] ?? ICONS.edited;
          const Icon = e.kind === 'step' && e.summary.startsWith('Reabriu') ? RotateCcw : meta.icon;
          return (
            <li key={e.id} className="relative flex gap-3 pb-3">
              {i < events.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-1.5rem)] w-px bg-line" aria-hidden />}
              <span className={cn('z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', meta.tone)}>
                <Icon size={15} aria-hidden />
              </span>
              <div className="min-w-0 flex-1 pt-1">
                <p className={cn('text-sm text-ink', e.kind === 'note' && 'whitespace-pre-wrap')}>{e.summary}</p>
                <p className="text-xs text-muted">
                  {fmt(e.createdAt)}
                  {e.actorName && <> · {e.actorName}</>}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

/** Seção recolhível com o histórico, para modais de detalhe. */
export const HistoryDisclosure = ({ orderType = 'service', orderId }: { orderType?: 'service' | 'purchase'; orderId: string }) => {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [orderId]);
  return (
    <div className="border-t border-line pt-4">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 text-sm font-bold text-ink-2 hover:text-ink">
        Histórico e anotações {open ? '▾' : '▸'}
      </button>
      {open && <div className="mt-3"><OrderTimeline orderType={orderType} orderId={orderId} /></div>}
    </div>
  );
};
