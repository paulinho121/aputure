import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, Package, Users, Wrench, FileText, BarChart3, Database,
  ShoppingCart, Cloud, LogOut, Sun, Moon, Monitor, ClipboardCheck, UserCog, ShieldCheck, PackageSearch, PackagePlus, Truck, BellRing, Hourglass, Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { cn } from '../lib/cn';
import { useTheme, type ThemeChoice } from '../lib/theme';
import { ROLE_LABEL, can, type Permission } from '../lib/permissions';
import { openGlobalSearch } from './CommandPalette';

export type NavItem = { to: string; icon: typeof Wrench; label: string; permission?: Permission };

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Operação',
    items: [
      { to: '/', icon: LayoutDashboard, label: 'Painel', permission: 'shop.access' },
      { to: '/orders', icon: Wrench, label: 'Ordens de Serviço', permission: 'shop.access' },
      { to: '/bench', icon: ClipboardCheck, label: 'Bancada', permission: 'shop.access' },
      { to: '/avisos', icon: BellRing, label: 'Avisos', permission: 'shop.access' },
      { to: '/prazos', icon: Hourglass, label: 'Prazos', permission: 'shop.access' },
      { to: '/quotes', icon: FileText, label: 'Orçamentos', permission: 'shop.access' },
      { to: '/clients', icon: Users, label: 'Clientes', permission: 'shop.access' },
      { to: '/warranty', icon: ShieldCheck, label: 'Garantias', permission: 'shop.access' },
      { to: '/logistics', icon: Truck, label: 'Logística', permission: 'logistics.manage' },
    ],
  },
  {
    label: 'Estoque e compras',
    items: [
      { to: '/inventory', icon: Package, label: 'Estoque', permission: 'stock.view' },
      { to: '/receiving', icon: PackagePlus, label: 'Recebimento', permission: 'stock.receive' },
      { to: '/purchase-orders', icon: ShoppingCart, label: 'Ordens de Compra', permission: 'shop.access' },
      { to: '/warranty-parts', icon: PackageSearch, label: 'Peças de Garantia', permission: 'shop.access' },
    ],
  },
  {
    label: 'Gestão',
    items: [
      { to: '/reports', icon: BarChart3, label: 'Relatórios', permission: 'reports.view' },
      { to: '/team', icon: UserCog, label: 'Equipe', permission: 'team.manage' },
      { to: '/cloud', icon: Cloud, label: 'Nuvem', permission: 'shop.access' },
      { to: '/maintenance', icon: Database, label: 'Manutenção', permission: 'maintenance' },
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
  const { user, logout, liveStatus, notices, orderSla } = useApp();
  const lateCount = Object.values(orderSla).filter((s) => s.level === 'late').length;
  const pendingNotices = notices.filter((n) => !n.notified).length;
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

      {can(user, 'shop.access') || can(user, 'stock.view') ? (
        <div className="px-3">
          <button
            type="button" onClick={() => { onNavigate?.(); openGlobalSearch(); }}
            aria-label="Buscar no sistema (Ctrl+K)"
            className="flex w-full items-center gap-2.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Search size={16} aria-hidden />
            <span className="flex-1">Buscar…</span>
            <kbd className="hidden rounded border border-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 md:block">Ctrl K</kbd>
          </button>
        </div>
      ) : null}

      <nav aria-label="Principal" className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || can(user, i.permission)) })).filter((g) => g.items.length > 0).map((group) => (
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
                        <span className="flex-1">{label}</span>
                        {to === '/prazos' && lateCount > 0 && (
                          <span
                            aria-label={`${lateCount} OS atrasadas`}
                            className="min-w-[20px] rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-white"
                          >
                            {lateCount > 99 ? '99+' : lateCount}
                          </span>
                        )}
                        {to === '/avisos' && pendingNotices > 0 && (
                          <span
                            aria-label={`${pendingNotices} avisos pendentes`}
                            className="min-w-[20px] rounded-full bg-amber-400 px-1.5 py-0.5 text-center text-[11px] font-bold leading-none text-slate-900"
                          >
                            {pendingNotices > 99 ? '99+' : pendingNotices}
                          </span>
                        )}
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
        {import.meta.env.MODE === 'demo' && (
          <label className="mb-2 block text-[11px] text-slate-400">
            Entrar como
            <select
              aria-label="Entrar como (demo)"
              className="mt-1 w-full rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-white"
              value={localStorage.getItem('mci-demo-as') || 'demo-user'}
              onChange={(e) => { localStorage.setItem('mci-demo-as', e.target.value); location.reload(); }}
            >
              <option value="demo-user" className="text-black">Administrador</option>
              <option value="demo-tec" className="text-black">Técnico (Carlos)</option>
              <option value="demo-bal" className="text-black">Atendente (Ana)</option>
              <option value="demo-alm" className="text-black">Almoxarife (José)</option>
              <option value="demo-cli" className="text-black">Cliente (Marina)</option>
            </select>
          </label>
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
            {user && <p className="truncate text-[11px] font-medium text-brand-300">{ROLE_LABEL[user.role]}</p>}
            {liveStatus !== 'off' && (
              <p
                role="status"
                title={liveStatus === 'live' ? 'Conectado: as alterações de outras pessoas aparecem na hora.' : 'Sem conexão ao vivo. O sistema confere as alterações a cada 30 segundos até voltar.'}
                className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400"
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', liveStatus === 'live' ? 'bg-emerald-400' : 'animate-pulse bg-amber-400')} aria-hidden />
                {liveStatus === 'live' ? 'Ao vivo' : liveStatus === 'connecting' ? 'Conectando…' : 'Reconectando…'}
              </p>
            )}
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
