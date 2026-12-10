import React, { useCallback, useEffect, useState } from 'react';
import { Copy, MessageCircle, Send, X } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, Select, confirmAction, toast, type Tone } from '../ui';
import {
  DEFAULT_INVITE_DAYS, INVITE_DAY_OPTIONS, STATE_LABEL, createInvite, daysLeft, inviteMessage, inviteUrl,
  listInvites, revokeInvite, whatsappLink, type CreatedInvite, type InviteRole, type InviteRow, type InviteState,
} from '../../lib/invites';
import { ROLES, ROLE_LABEL } from '../../lib/permissions';

const STATE_TONE: Record<InviteState, Tone> = { pending: 'info', used: 'success', revoked: 'neutral', expired: 'warning' };

const fmt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/** Convites de acesso: gera o link, copia ou manda pelo WhatsApp, acompanha e cancela. Só para admin. */
export const InvitesCard = () => {
  const [rows, setRows] = useState<InviteRow[] | null>(null);
  const [role, setRole] = useState<InviteRole>('tecnico');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [days, setDays] = useState<number>(DEFAULT_INVITE_DAYS);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => listInvites().then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      setCreated(await createInvite(role, { name, email, days }));
      setName(''); setEmail('');
      load();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível gerar o convite.');
    } finally { setBusy(false); }
  };

  const revoke = async (row: InviteRow) => {
    const yes = await confirmAction({
      message: `Cancelar o convite ${row.name || row.email ? `de ${row.name || row.email}` : `de ${ROLE_LABEL[row.role]}`}? O link deixa de funcionar na hora.`,
      confirmLabel: 'Cancelar convite',
    });
    if (!yes) return;
    try {
      await revokeInvite(row.id);
      if (created?.id === row.id) setCreated(null);
      toast.success('Convite cancelado.');
      load();
    } catch (err: any) { toast.error(err?.message || 'Não foi possível cancelar.'); }
  };

  const link = created ? inviteUrl(created.token) : '';
  const message = created ? inviteMessage(created) : '';
  const pending = (rows ?? []).filter((r) => r.state === 'pending').length;

  return (
    <Card>
      <CardHeader
        title="Convites de acesso"
        description="Só entra na equipe quem recebe um convite. Gere o link e envie pelo WhatsApp: ele vale uma vez e expira."
        action={pending > 0 ? <Badge tone="info" dot>{pending} aguardando</Badge> : undefined}
      />
      <CardBody className="space-y-5">
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[10rem_1fr_1fr_8rem_auto] xl:items-end">
          <Field label="Perfil">
            {(p) => <Select {...p} value={role} onChange={(e) => setRole(e.target.value as InviteRole)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select>}
          </Field>
          <Field label="Nome (opcional)">
            {(p) => <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Como a pessoa se chama" />}
          </Field>
          <Field label="E-mail (opcional)">
            {(p) => <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="só este e-mail poderá usar" />}
          </Field>
          <Field label="Vale por">
            {(p) => <Select {...p} value={days} onChange={(e) => setDays(Number(e.target.value))}>{INVITE_DAY_OPTIONS.map((d) => <option key={d} value={d}>{d} {d === 1 ? 'dia' : 'dias'}</option>)}</Select>}
          </Field>
          <Button type="submit" loading={busy} icon={<Send size={16} />} className="sm:col-span-2 xl:col-span-1">Gerar convite</Button>
        </form>

        {created && (
          <div className="rounded-xl border border-brand-500/40 bg-brand-500/5 p-4" role="status">
            <p className="text-sm font-semibold text-ink">
              Convite pronto{created.name ? ` para ${created.name}` : ''} — {ROLE_LABEL[created.role]}
              {created.email ? <span className="font-normal text-ink-2"> · só para {created.email}</span> : null}
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                readOnly aria-label="Link do convite" value={link} onFocus={(e) => e.currentTarget.select()}
                className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 font-mono text-xs text-ink-2 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              />
              <Button
                variant="secondary" icon={<Copy size={16} />}
                onClick={() => navigator.clipboard?.writeText(message).then(() => toast.success('Mensagem copiada.'), () => toast.error('Não foi possível copiar.'))}
              >
                Copiar mensagem
              </Button>
              <a
                href={whatsappLink(message)} target="_blank" rel="noreferrer"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#15803d] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#166534] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <MessageCircle size={16} aria-hidden /> WhatsApp
              </a>
            </div>
            <p className="mt-2 text-xs text-muted">
              Este link só aparece agora. Se perder, cancele o convite e gere outro. Vale até {new Date(created.expiresAt).toLocaleDateString('pt-BR')}.
            </p>
          </div>
        )}

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        {rows && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <caption className="sr-only">Convites enviados</caption>
              <thead>
                <tr className="text-xs uppercase tracking-wide text-ink-2">
                  <th className="pb-2 pr-3 font-semibold">Convidado</th>
                  <th className="pb-2 pr-3 font-semibold">Perfil</th>
                  <th className="pb-2 pr-3 font-semibold">Situação</th>
                  <th className="pb-2 pr-3 font-semibold">Prazo</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {rows.map((r) => (
                  <tr key={r.id} className="align-middle">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-ink">{r.state === 'used' && r.usedBy ? r.usedBy : (r.name || r.email || <span className="text-muted">Sem destinatário fixo</span>)}</p>
                      {r.state !== 'used' && r.name && r.email && <p className="text-xs text-muted">{r.email}</p>}
                    </td>
                    <td className="py-2.5 pr-3 text-ink-2">{ROLE_LABEL[r.role]}</td>
                    <td className="py-2.5 pr-3"><Badge tone={STATE_TONE[r.state]}>{STATE_LABEL[r.state]}</Badge></td>
                    <td className="py-2.5 pr-3 text-xs text-ink-2">
                      {r.state === 'used' && r.usedAt ? `Aceito em ${fmt(r.usedAt)}`
                        : r.state === 'pending' ? `${daysLeft(r.expiresAt)} ${daysLeft(r.expiresAt) === 1 ? 'dia' : 'dias'} (até ${fmt(r.expiresAt)})`
                        : `Criado em ${fmt(r.createdAt)}`}
                    </td>
                    <td className="py-2.5 text-right">
                      {r.state === 'pending' && (
                        <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={() => revoke(r)} aria-label={`Cancelar convite de ${r.name || r.email || ROLE_LABEL[r.role]}`}>Cancelar</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows && rows.length === 0 && <p className="text-center text-sm text-muted">Nenhum convite enviado ainda.</p>}
      </CardBody>
    </Card>
  );
};
