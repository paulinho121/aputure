import React, { useMemo, useState } from 'react';
import { BellRing, CheckCheck, MessageCircle, PhoneOff } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, StatusBadge, toast } from '../components/ui';
import { NotifyClient } from '../components/workshop/NotifyClient';
import { TemplatesEditor } from '../components/notices/TemplatesEditor';
import { NOTICE_PURPOSE, normalizePhone } from '../lib/notifications';
import { markNoticeDone, sinceLabel, type Notice } from '../lib/notices';
import { can } from '../lib/permissions';
import type { OrderStatus } from '../types';

/**
 * Fila de avisos ao cliente: OS que mudaram de situação e o cliente ainda não foi avisado.
 * Um clique abre a mensagem pronta (WhatsApp/e-mail); o envio fica no histórico da OS e a OS sai da fila.
 */
const Notices = () => {
  const { user, orders, clients, settings, notices, reloadNotices } = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  const rows = useMemo(() => notices.map((n) => {
    const order = orders.find((o) => o.id === n.orderId);
    return { n, order, client: order ? clients.find((c) => c.id === order.clientId) : undefined };
  }).filter((r) => r.order), [notices, orders, clients]);

  const pending = rows.filter((r) => !r.n.notified).sort((a, b) => a.n.since.localeCompare(b.n.since)); // mais antigos primeiro
  const done = rows.filter((r) => r.n.notified).sort((a, b) => (b.n.lastNoticeAt ?? '').localeCompare(a.n.lastNoticeAt ?? ''));
  const current = openId ? rows.find((r) => r.n.orderId === openId) : undefined;

  const alreadyTold = async (n: Notice) => {
    setBusyId(n.orderId);
    try { await markNoticeDone(n.orderId, n.status as OrderStatus); await reloadNotices(); toast.success(`${n.orderId}: marcada como avisada.`); }
    catch (err: any) { toast.error(err?.message || 'Não consegui registrar.'); }
    finally { setBusyId(null); }
  };

  const Line = ({ r, isDone }: { r: (typeof rows)[number]; isDone?: boolean }) => {
    const { n, order, client } = r;
    const noPhone = !normalizePhone(client?.phone);
    return (
      <li className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 first:border-t-0">
        <div className="min-w-0 flex-1 basis-64">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
            <span className="font-mono text-[13px]">{n.orderId}</span>
            <StatusBadge status={n.status} />
            {!isDone && noPhone && <Badge tone="warning"><PhoneOff size={12} aria-hidden /> Sem telefone</Badge>}
          </p>
          <p className="truncate text-sm text-ink-2">{client?.name ?? 'Cliente não informado'} · {order!.model}</p>
          <p className="text-xs text-muted">
            {isDone
              ? `Avisado por ${n.lastNoticeChannel ?? '—'}${n.lastNoticeBy ? ` (${n.lastNoticeBy})` : ''} ${n.lastNoticeAt ? sinceLabel(n.lastNoticeAt) : ''}`
              : `${NOTICE_PURPOSE[n.status] ?? 'Avisar o cliente'} · nesta situação ${sinceLabel(n.since)}`}
          </p>
        </div>
        {!isDone && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon={<MessageCircle size={14} />} onClick={() => setOpenId(n.orderId)}>Avisar</Button>
            <Button size="sm" variant="ghost" icon={<CheckCheck size={14} />} loading={busyId === n.orderId} onClick={() => alreadyTold(n)} title="Já avisei por telefone ou pessoalmente">Já avisei</Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <div>
      <PageHeader
        title="Avisos ao cliente"
        description="OS que mudaram de situação e o cliente ainda não foi avisado. Avisar abre a mensagem pronta no WhatsApp ou e-mail."
      />

      <Card className="mb-6">
        <CardHeader title={`Pendentes (${pending.length})`} description="Das mais antigas para as mais recentes." />
        {pending.length === 0 ? (
          <EmptyState icon={<BellRing size={28} />} title="Nenhum aviso pendente" description="Todos os clientes foram avisados da situação atual da OS." />
        ) : (
          <ul>{pending.map((r) => <Line key={r.n.orderId} r={r} />)}</ul>
        )}
      </Card>

      {done.length > 0 && (
        <Card className="mb-6">
          <CardHeader
            title={`Já avisados (${done.length})`}
            action={<Button size="sm" variant="ghost" onClick={() => setShowDone((v) => !v)}>{showDone ? 'Ocultar' : 'Mostrar'}</Button>}
          />
          {showDone && <ul>{done.map((r) => <Line key={r.n.orderId} r={r} isDone />)}</ul>}
        </Card>
      )}

      {can(user, 'messages.edit') && <TemplatesEditor />}

      {current?.order && (
        <NotifyClient
          open onClose={() => setOpenId(null)} order={current.order} client={current.client} settings={settings}
          onSent={() => setOpenId(null)}
        />
      )}
    </div>
  );
};

export default Notices;
