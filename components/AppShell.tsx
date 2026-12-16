import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, Search, X } from 'lucide-react';
import Sidebar from './Sidebar';
import CommandPalette, { openGlobalSearch } from './CommandPalette';

/** Moldura das telas autenticadas: barra lateral (gaveta no celular) + conteúdo. */
const AppShell = ({ children }: { children: React.ReactNode }) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => setDrawerOpen(false), [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Desktop: barra fixa */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 md:block">
        <Sidebar />
      </aside>

      {/* Celular: barra superior + gaveta */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur md:hidden">
        <button
          onClick={() => setDrawerOpen(true)}
          aria-label="Abrir menu"
          aria-expanded={drawerOpen}
          className="-ml-2 rounded-lg p-2 text-ink-2 hover:bg-surface-2"
        >
          <Menu size={22} />
        </button>
        <img src="/mci-logo.png" alt="MCI" className="h-6 w-auto" />
        <span className="flex-1 text-sm font-semibold text-ink">Assistência Técnica</span>
        <button onClick={openGlobalSearch} aria-label="Buscar no sistema" className="-mr-2 rounded-lg p-2 text-ink-2 hover:bg-surface-2">
          <Search size={20} />
        </button>
      </header>

      {drawerOpen && (
        <div className="no-print fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 animate-fade-in bg-black/50" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85%] animate-slide-up shadow-pop">
            <Sidebar onNavigate={() => setDrawerOpen(false)} />
            <button
              onClick={() => setDrawerOpen(false)}
              aria-label="Fechar menu"
              className="absolute right-2 top-2 rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X size={20} />
            </button>
          </div>
        </div>
      )}

      <main className="md:pl-64">
        <div className="mx-auto w-full max-w-[1500px] p-4 md:p-8">
          {children}
          <footer className="no-print mt-12 border-t border-line pt-5 text-center text-xs text-muted">
            © {new Date().getFullYear()} MCI · Centro oficial de assistência Aputure, Amaran, Creamsource e Astera ·
            Desenvolvido por <span className="font-semibold text-brand-700">Paulinho Fernando</span>
          </footer>
        </div>
      </main>

      <CommandPalette />
    </div>
  );
};

export default AppShell;
