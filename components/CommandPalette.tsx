import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, CornerDownLeft } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { can } from '../lib/permissions';
import { searchAll, type HitGroup, type SearchHit } from '../lib/globalSearch';
import { NAV_GROUPS } from './Sidebar';
import { ModalShell } from './ui';
import { cn } from '../lib/cn';

export const OPEN_SEARCH_EVENT = 'mci:open-search';
/** Abre a busca global de qualquer ponto (botão da barra lateral, do topo no celular…). */
export const openGlobalSearch = () => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));

const GROUP_ORDER: HitGroup[] = ['Ir para', 'Ordens de serviço', 'Clientes', 'Peças'];

/** Busca global: Ctrl+K (ou ⌘K, ou "/") abre; setas navegam; Enter abre; Esc fecha. */
const CommandPalette = () => {
  const { user, orders, clients, parts } = useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); return; }
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setOpen(true); }
    };
    const onOpen = () => setOpen(true);
    document.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => { document.removeEventListener('keydown', onKey); window.removeEventListener(OPEN_SEARCH_EVENT, onOpen); };
  }, []);

  useEffect(() => { if (open) { setTerm(''); setActive(0); } }, [open]);
  useEffect(() => setActive(0), [term]);

  const pages = useMemo(
    () => NAV_GROUPS.flatMap((g) => g.items).filter((i) => !i.permission || can(user, i.permission)).map((i) => ({ to: i.to, label: i.label })),
    [user],
  );
  const hits = useMemo(
    () => (open ? searchAll({ term, pages, orders, clients, parts, canDocs: can(user, 'shop.access'), canParts: can(user, 'stock.view') }) : []),
    [open, term, pages, orders, clients, parts, user],
  );
  // A lista é mostrada por grupo; a seta percorre na mesma ordem da tela.
  const ordered = useMemo(() => GROUP_ORDER.flatMap((g) => hits.filter((h) => h.group === g)), [hits]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, ordered]);

  if (!open) return null;

  const go = (h: SearchHit | undefined) => { if (!h) return; setOpen(false); navigate(h.to); };
  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(ordered.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); go(ordered[active]); }
  };

  let index = -1;
  return (
    <ModalShell onClose={() => setOpen(false)} label="Busca">
      <div className="mb-auto mt-[8vh] flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} className="shrink-0 text-muted" aria-hidden />
          <input
            autoFocus value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={onInputKey}
            role="combobox" aria-expanded aria-controls="busca-global-lista" aria-autocomplete="list"
            aria-activedescendant={ordered[active] ? `busca-${ordered[active].key}` : undefined}
            aria-label="Buscar no sistema" placeholder="Buscar OS, cliente, peça ou ir para uma tela…"
            className="h-14 flex-1 bg-transparent text-base text-ink placeholder:text-muted focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <kbd className="hidden rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-muted sm:block">Esc</kbd>
        </div>

        <ul id="busca-global-lista" ref={listRef} role="listbox" aria-label="Resultados" className="min-h-0 flex-1 overflow-y-auto p-2">
          {ordered.length === 0 && (
            <li role="presentation" className="px-3 py-10 text-center text-sm text-muted">
              Nada encontrado para “{term}”. Tente o número da OS, o nome do cliente, o modelo ou o SKU da peça.
            </li>
          )}
          {GROUP_ORDER.map((group) => {
            const items = ordered.filter((h) => h.group === group);
            if (!items.length) return null;
            return (
              <li key={group} role="presentation">
                <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{group}</p>
                <ul role="presentation">
                  {items.map((h) => {
                    index += 1;
                    const i = index;
                    return (
                      <li
                        key={h.key} id={`busca-${h.key}`} role="option" aria-selected={i === active}
                        onMouseMove={() => setActive(i)} onClick={() => go(h)}
                        className={cn('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2', i === active ? 'bg-brand-50 dark:bg-brand-500/15' : 'hover:bg-surface-2')}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink">{h.title}</p>
                          {h.subtitle && <p className="truncate text-xs text-muted">{h.subtitle}</p>}
                        </div>
                        {i === active && <CornerDownLeft size={14} className="shrink-0 text-muted" aria-hidden />}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
        <p className="hidden border-t border-line bg-surface-2 px-4 py-2 text-[11px] text-muted sm:block">↑ ↓ para escolher · Enter para abrir · Esc para fechar</p>
      </div>
    </ModalShell>
  );
};

export default CommandPalette;
