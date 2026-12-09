import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { cn } from '../../lib/cn';

type Kind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: Kind;
  message: string;
}

// Armazenamento fora do React: qualquer arquivo (inclusive o AppContext)
// pode chamar toast.error('...') sem precisar de hook ou provider.
let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const push = (kind: Kind, message: string, ms = kind === 'error' ? 7000 : 4000) => {
  const id = nextId++;
  items = [...items, { id, kind, message }].slice(-4);
  emit();
  setTimeout(() => dismiss(id), ms);
};

const dismiss = (id: number) => {
  items = items.filter((t) => t.id !== id);
  emit();
};

export const toast = {
  success: (message: string) => push('success', message),
  error: (message: string) => push('error', message),
  info: (message: string) => push('info', message),
};

const styles: Record<Kind, { icon: React.ReactNode; bar: string }> = {
  success: { icon: <CheckCircle2 size={18} className="text-green-600" />, bar: 'border-l-green-500' },
  error: { icon: <AlertCircle size={18} className="text-red-600" />, bar: 'border-l-red-500' },
  info: { icon: <Info size={18} className="text-blue-600" />, bar: 'border-l-blue-500' },
};

/** Monte uma única vez, perto da raiz da aplicação. */
export const Toaster = () => {
  const [, force] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  // Um <dialog> aberto fica na "camada superior" do navegador e cobre qualquer
  // z-index. Por isso os avisos usam a mesma camada (popover) e são reapresentados
  // a cada novo aviso, ficando sempre acima de um modal aberto.
  useEffect(() => {
    const el = ref.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el?.showPopover) return;
    try {
      el.hidePopover?.();
    } catch { /* já estava fechado */ }
    if (items.length > 0) el.showPopover();
  });

  return (
    <div
      ref={ref}
      popover="manual"
      aria-live="polite"
      className="no-print pointer-events-none fixed inset-auto bottom-4 right-4 m-0 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 overflow-visible border-0 bg-transparent p-0"
    >
      {items.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'pointer-events-auto flex items-start gap-3 rounded-lg border border-line border-l-4 bg-surface p-3 shadow-pop animate-slide-up',
            styles[t.kind].bar,
          )}
        >
          <span className="mt-0.5 shrink-0">{styles[t.kind].icon}</span>
          <p className="min-w-0 flex-1 whitespace-pre-line text-sm text-ink">{t.message}</p>
          <button
            onClick={() => dismiss(t.id)}
            aria-label="Dispensar aviso"
            className="shrink-0 rounded p-0.5 text-muted hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
};
