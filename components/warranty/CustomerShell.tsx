import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { isStaffRole } from '../../lib/permissions';

/** Moldura das telas voltadas ao cliente (sem a barra lateral da equipe). */
export const CustomerShell = ({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) => {
  const { user, logout } = useApp();
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 w-full max-w-4xl items-center gap-3 px-4">
          <Link to="/garantia" className="flex items-center gap-2" aria-label="Garantia MCI">
            <img src="/mci-logo.png" alt="MCI" className="h-7 w-auto" />
            <span className="hidden text-sm font-semibold sm:inline">Garantia</span>
          </Link>
          <nav className="ml-auto flex items-center gap-1 text-sm" aria-label="Cliente">
            <Link to="/garantia" className="rounded-lg px-3 py-1.5 font-medium text-ink-2 hover:bg-surface-2">Consultar</Link>
            {user ? (
              <>
                <Link to="/minha-conta" className="rounded-lg px-3 py-1.5 font-medium text-ink-2 hover:bg-surface-2">Meus produtos</Link>
                <Link to="/minha-conta/coletas" className="rounded-lg px-3 py-1.5 font-medium text-ink-2 hover:bg-surface-2">Coletas</Link>
                {isStaffRole(user.role) && <Link to="/" className="rounded-lg px-3 py-1.5 font-medium text-brand-700 hover:bg-surface-2">Sistema</Link>}
                <button
                  onClick={async () => { await logout(); navigate('/garantia'); }}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium text-ink-2 hover:bg-surface-2"
                  aria-label="Sair da conta"
                >
                  <LogOut size={15} aria-hidden /> <span className="hidden sm:inline">Sair</span>
                </button>
              </>
            ) : (
              <Link to="/conta/entrar" className="rounded-lg bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700">Entrar</Link>
            )}
          </nav>
        </div>
      </header>

      <main className={`mx-auto w-full flex-1 px-4 py-6 md:py-10 ${wide ? 'max-w-5xl' : 'max-w-2xl'}`}>{children}</main>

      <footer className="border-t border-line py-5 text-center text-xs text-muted">
        <p className="flex items-center justify-center gap-1.5"><ShieldCheck size={13} aria-hidden /> Seus dados e sua nota fiscal ficam protegidos e só a assistência técnica tem acesso.</p>
        <p className="mt-1">&copy; {new Date().getFullYear()} MCI · <Link to="/login" className="hover:underline">Acesso da equipe</Link></p>
      </footer>
    </div>
  );
};

/** Selo colorido da situação da garantia. */
export const stateTone = { pending: 'warning', active: 'success', expired: 'neutral', rejected: 'danger' } as const;
