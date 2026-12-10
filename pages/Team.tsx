import React, { useCallback, useEffect, useState } from 'react';
import { Check, Minus, UserCog } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, PageHeader, Select, toast } from '../components/ui';
import {
  addStaffMember, fetchTeam, formatDuration, setUserRole, workSummary, type WorkSummary,
} from '../lib/team';
import { PERMISSIONS, ROLES, ROLE_HINT, ROLE_LABEL, roleCan } from '../lib/permissions';
import type { Role, TeamMember } from '../types';
import { TvPanelCard } from '../components/team/TvPanelCard';
import { InvitesCard } from '../components/team/InvitesCard';

type Period = 'today' | 'week' | 'month';
const PERIOD_LABEL: Record<Period, string> = { today: 'Hoje', week: 'Últimos 7 dias', month: 'Este mês' };

const rangeOf = (p: Period): [Date, Date] => {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (p === 'week') start.setDate(start.getDate() - 6);
  if (p === 'month') start.setDate(1);
  return [start, new Date(now.getTime() + 60_000)];
};

const MemberRow = ({ member, isMe, onSaved }: { member: TeamMember; isMe: boolean; onSaved: () => void }) => {
  const [name, setName] = useState(member.name ?? '');
  const [role, setRole] = useState<Role>(member.role);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setName(member.name ?? ''); setRole(member.role); }, [member.name, member.role]);

  const dirty = name.trim() !== (member.name ?? '') || role !== member.role;
  const save = async () => {
    setSaving(true);
    try {
      await setUserRole(member.id, role, name);
      toast.success('Perfil atualizado.');
      onSaved();
    } catch (err: any) {
      setRole(member.role);
      toast.error(err?.message || 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr className="align-middle">
      <td className="py-3 pr-3">
        <p className="text-sm font-medium text-ink">{member.email || 'sem e-mail'} {isMe && <Badge tone="info" className="ml-1">você</Badge>}</p>
      </td>
      <td className="py-3 pr-3">
        <Input aria-label={`Nome de ${member.email}`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Nome na bancada e no histórico" className="h-9" />
      </td>
      <td className="py-3 pr-3">
        <Select aria-label={`Perfil de ${member.email}`} value={role} onChange={(e) => setRole(e.target.value as Role)} className="h-9 w-40">
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          <option value="cliente">Remover da equipe</option>
        </Select>
      </td>
      <td className="py-3 text-right">
        <Button size="sm" onClick={save} loading={saving} disabled={!dirty}>Salvar</Button>
      </td>
    </tr>
  );
};

/** Equipe: perfis de acesso, horas trabalhadas por pessoa e o que cada perfil pode fazer. */
const Team = () => {
  const { user } = useApp();
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [period, setPeriod] = useState<Period>('week');
  const [summary, setSummary] = useState<WorkSummary | null>(null);
  const [error, setError] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<Exclude<Role, 'cliente'>>('tecnico');
  const [adding, setAdding] = useState(false);

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    try {
      await addStaffMember(newEmail, newRole);
      toast.success('Pessoa adicionada à equipe.');
      setNewEmail('');
      await loadTeam();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível adicionar.');
    } finally { setAdding(false); }
  };

  const loadTeam = useCallback(async () => {
    try { setMembers(await fetchTeam()); setError(''); }
    catch (err: any) { setError(err?.message || 'Não foi possível carregar a equipe.'); }
  }, []);
  useEffect(() => { void loadTeam(); }, [loadTeam]);

  useEffect(() => {
    let cancelled = false;
    setSummary(null);
    const [from, to] = rangeOf(period);
    workSummary(from, to).then((s) => !cancelled && setSummary(s)).catch(() => !cancelled && setSummary({ byUser: [], byOrder: [] }));
    return () => { cancelled = true; };
  }, [period]);

  const maxSeconds = Math.max(1, ...(summary?.byUser.map((u) => u.seconds) ?? [1]));

  return (
    <div className="space-y-6">
      <PageHeader title="Equipe" description="Quem acessa o sistema, o que cada perfil pode fazer e quanto tempo foi trabalhado." />

      <Card>
        <CardHeader title="Pessoas e perfis" description="O perfil vale a partir do próximo acesso da pessoa." />
        <CardBody>
          {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
          {members === null ? <p className="text-sm text-muted">Carregando…</p> : members.length === 0 ? (
            <EmptyState title="Nenhum usuário" icon={<UserCog size={24} aria-hidden />} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead className="text-xs uppercase tracking-wide text-muted">
                  <tr><th className="pb-2 pr-3 font-semibold">Usuário</th><th className="pb-2 pr-3 font-semibold">Nome</th><th className="pb-2 pr-3 font-semibold">Perfil</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {members.map((m) => <MemberRow key={m.id} member={m} isMe={m.id === user?.id} onSaved={loadTeam} />)}
                </tbody>
              </table>
            </div>
          )}
          <form onSubmit={addMember} className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5">
            <Field label="Adicionar pessoa à equipe (e-mail da conta)" className="min-w-[240px] flex-1">
              {(p) => <Input {...p} type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="pessoa@empresa.com" />}
            </Field>
            <Field label="Perfil" className="w-44">
              {(p) => <Select {...p} value={newRole} onChange={(e) => setNewRole(e.target.value as Exclude<Role, 'cliente'>)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>}
            </Field>
            <Button type="submit" loading={adding} disabled={!newEmail.trim()}>Adicionar</Button>
          </form>
          <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-2">
            Para <b>novas pessoas</b>, use <b>Convites de acesso</b> logo abaixo. Este campo serve para quem <b>já tem conta</b> (por exemplo, criada como
            cliente): informe o e-mail dela para dar acesso à equipe. Quem cria conta sozinho entra como <b>cliente</b>, sem acesso ao sistema.
          </p>
        </CardBody>
      </Card>

      <InvitesCard />

      <TvPanelCard />

      <Card>
        <CardHeader
          title="Horas trabalhadas"
          description="Soma dos cronômetros da bancada."
          action={
            <div role="radiogroup" aria-label="Período" className="inline-flex rounded-lg bg-surface-2 p-1">
              {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
                <button
                  key={p} role="radio" aria-checked={period === p} onClick={() => setPeriod(p)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${period === p ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink'}`}
                >
                  {PERIOD_LABEL[p]}
                </button>
              ))}
            </div>
          }
        />
        <CardBody>
          {summary === null ? <p className="text-sm text-muted">Carregando…</p> : summary.byUser.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Nenhum tempo registrado neste período.</p>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-2">Por pessoa</h3>
                <ul className="space-y-3">
                  {summary.byUser.map((u) => (
                    <li key={u.userId}>
                      <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate text-ink">{u.userName}</span>
                        <span className="shrink-0 tabular-nums text-ink-2"><b className="font-semibold text-ink">{formatDuration(u.seconds)}</b> · {u.orders} OS</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(3, (u.seconds / maxSeconds) * 100)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-2">OS com mais tempo</h3>
                <ol className="divide-y divide-line/60 text-sm">
                  {summary.byOrder.slice(0, 8).map((o) => (
                    <li key={o.orderId} className="flex items-center justify-between py-2">
                      <span className="font-mono text-xs text-ink-2">{o.orderId}</span>
                      <span className="tabular-nums font-semibold text-ink">{formatDuration(o.seconds)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="O que cada perfil pode fazer" description="“No banco” = o servidor também barra, mesmo que alguém tente por fora da tela." />
        <CardBody>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="pb-2 pr-3 font-semibold">Ação</th>
                  {ROLES.map((r) => <th key={r} className="px-3 pb-2 text-center font-semibold">{ROLE_LABEL[r]}</th>)}
                  <th className="pb-2 pl-3 text-center font-semibold">No banco</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {(Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]).map((k) => (
                  <tr key={k}>
                    <td className="py-2 pr-3 text-ink">{PERMISSIONS[k].label}</td>
                    {ROLES.map((r) => (
                      <td key={r} className="px-3 py-2 text-center">
                        {roleCan(r, k)
                          ? <Check size={16} className="mx-auto text-green-600" aria-label="Pode" />
                          : <Minus size={16} className="mx-auto text-muted" aria-label="Não pode" />}
                      </td>
                    ))}
                    <td className="py-2 pl-3 text-center text-xs text-muted">{PERMISSIONS[k].enforced ? 'sim' : 'só na tela'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-4 grid gap-2 text-xs text-muted sm:grid-cols-3">
            {ROLES.map((r) => <li key={r}><b className="font-semibold text-ink-2">{ROLE_LABEL[r]}:</b> {ROLE_HINT[r]}</li>)}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
};

export default Team;
