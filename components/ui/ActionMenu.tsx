import React, { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface ActionItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  danger?: boolean;
  /** Linha separadora antes do item (agrupa ações perigosas). */
  separated?: boolean;
}

/**
 * Menu "Mais ações": agrupa as ações secundárias para a principal ter destaque.
 * Teclado: Enter/Espaço/↓ abre, ↑↓ navegam, Esc fecha (sem fechar o diálogo em volta), Tab fecha.
 */
export const ActionMenu = ({ label = 'Mais ações', items, placement = 'top' }: { label?: string; items: ActionItem[]; placement?: 'top' | 'bottom' }) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const focusItem = (delta: 1 | -1 | 'first') => {
    const els = Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    if (!els.length) return;
    const at = els.indexOf(document.activeElement as HTMLElement);
    els[delta === 'first' ? 0 : (at + delta + els.length) % els.length].focus();
  };

  const close = (refocus = true) => { setOpen(false); if (refocus) trigger.current?.focus(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab' && open) setOpen(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) { setOpen(true); setTimeout(() => focusItem('first')); } else focusItem(1); }
    else if (e.key === 'ArrowUp' && open) { e.preventDefault(); focusItem(-1); }
  };

  return (
    <div ref={root} className="relative sm:w-auto" onKeyDown={onKeyDown}>
      <button
        ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface px-3 sm:w-auto text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-surface-2"
      >
        <MoreHorizontal size={16} aria-hidden /> {label}
      </button>
      {open && (
        <div
          id={menuId} role="menu" aria-label={label}
          className={cn('absolute right-0 z-30 min-w-56 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-xl', placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2')}
        >
          {items.map((it) => (
            <React.Fragment key={it.key}>
              {it.separated && <div role="separator" className="my-1 h-px bg-line" />}
              <button
                type="button" role="menuitem"
                onClick={() => { close(false); it.onSelect(); }}
                className={cn('flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm font-medium hover:bg-surface-2 focus:bg-surface-2 focus:outline-none', it.danger ? 'text-red-600' : 'text-ink')}
              >
                {it.icon && <span className="shrink-0" aria-hidden>{it.icon}</span>}
                {it.label}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};
