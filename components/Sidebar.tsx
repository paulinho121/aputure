import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Package, Users, Wrench, FileText, BarChart3, Database,
  ShoppingCart, Cloud, LogOut, Sun, Moon, Monitor, ClipboardCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cn } from '../lib/cn';
import { useTheme, type ThemeChoice } from '../lib/theme';

const groups = [
  {
    label: 'Operação',
    items: [
      { to: '/', icon: LayoutDashboard, label: 'Painel' },
      { to: '/orders', icon: Wrench, label: 'Ordens de Serviço' },
      { to: '/bench', icon: ClipboardCheck, label: 'Bancada' },
      { to: '/quotes', icon: FileText, label: 'Orçamentos' },
      { to: '/clients', icon: Users, label: 'Clientes' },
    ],
  },
  {
    label: 'Estoque e compras',
    items: [
      { to: '/inventory', icon: Package, label: 'Estoque' },
      { to: '/purchase-orders', icon: ShoppingCart, label: 'Ordens de Compra' },
    ],
  },
  {
    label: 'Gestão',
    items: [
      { to: '/reports', icon: BarChart3, label: 'Relatórios' },
      { to: '/cloud', icon: Cloud, label: 'Nuvem' },
      { to: '/maintenance', icon: Database, label: 'Manutenção' },
    ],
  },
];

const initials = (name?: string, email?: string) =>
  (name || email || '?')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/** Conteúdo da barra lateral; usado fixo no desktop e dentro da gaveta no celular. */
const Sidebar = ({ onNavigate }: { onNavigate?: () => void }) => {
  const { user, logout } = useApp();
  const { choice, set } = useTheme();

  return (
    <div className="flex h-full flex-col bg-sidebar text-slate-300">
      <div className="flex items-center gap-3 px-5 pb-4 pt-6">
        <div className="rounded-lg bg-white px-2.5 py-1.5">
          <img src="/mci-logo.png" alt="MCI" className="h-7 w-auto object-contain" />
        </div>
        <div className="leading-tight">
          <p className="text-sm font-semibold text-white">Assistência Técnica</p>
          <p className="text-[11px] text-slate-400">Centro oficial</p>
        </div>
      </div>

      <nav aria-label="Principal" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map(({ to, icon: Icon, label }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={to === '/'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                        isActive
                          ? 'bg-brand-500/15 text-brand-300'
                          : 'text-slate-400 hover:bg-white/5 hover:text-white',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand-400" aria-hidden />
                        )}
                        <Icon size={18} aria-hidden />
                        <span>{label}</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        {import.meta.env.MODE === 'demo' && (
          <p className="mb-2 rounded-md bg-amber-400/15 px-2.5 py-1.5 text-center text-[11px] font-semibold text-amber-300">
            MODO DEMO · dados fictícios
          </p>
        )}
        <div role="radiogroup" aria-label="Tema" className="mb-2 grid grid-cols-3 gap-1 rounded-lg bg-white/5 p-1">
          {([['light', Sun, 'Claro'], ['system', Monitor, 'Automático'], ['dark', Moon, 'Escuro']] as [ThemeChoice, typeof Sun, string][]).map(
            ([value, Icon, label]) => (
              <button
                key={value}
                role="radio"
                aria-checked={choice === value}
                aria-label={label}
                title={label}
                onClick={() => set(value)}
                className={cn(
                  'flex items-center justify-center rounded-md py-1.5 transition-colors',
                  choice === value ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-slate-200',
                )}
              >
                <Icon size={15} aria-hidden />
              </button>
            ),
          )}
        </div>
        <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-500/20 text-xs font-bold text-brand-300"
            aria-hidden
          >
            {initials(user?.name, user?.email)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{user?.name || 'Técnico'}</p>
            <p className="truncate text-xs text-slate-400">{user?.email}</p>
          </div>
          <button
            onClick={() => {
              onNavigate?.();
              logout();
            }}
            aria-label="Sair"
            title="Sair"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            <LogOut size={18} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
