import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileText, Receipt } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Badge, Button, Card, CardBody, CardHeader } from '../ui';
import { BillingModal } from './BillingModal';
import { canBill, fetchBillingSubmissions, TIPO_LABEL } from '../../lib/billing';
import { can } from '../../lib/permissions';
import { brl } from '../../lib/money';
import type { BillingSubmission, Client, ServiceOrder } from '../../types';

/** Último passo da OS: enviar a nota (NF-e de peças e/ou NFS-e) para o faturamento. */
export const BillingPanel = ({ order, client }: { order: ServiceOrder; client?: Client }) => {
  const { user } = useApp();
  const [items, setItems] = useState<BillingSubmission[] | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try { setItems(await fetchBillingSubmissions(order.id)); } catch { setItems([]); }
  }, [order.id]);
  useEffect(() => { setItems(null); void load(); }, [load]);

  if (!can(user, 'billing.send') || !canBill(order.status)) return null;
  const sent = items ?? [];

  return (
    <>
      <Card>
        <CardHeader title="Faturamento" description="Envie as notas desta OS para o sistema de faturamento." />
        <CardBody className="space-y-3">
          {sent.length > 0 && (
            <ul className="space-y-2" aria-label="Notas enviadas">
              {sent.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm">
                  <CheckCircle2 size={16} className="shrink-0 text-green-600" aria-hidden />
                  <span className="font-medium text-ink">{TIPO_LABEL[s.tipo]}</span>
                  {s.numero && <span className="font-mono text-xs text-ink-2">nº {s.numero}</span>}
                  {s.amount != null && <span className="text-ink-2">{brl(s.amount)}</span>}
                  {s.duplicate && <Badge tone="neutral">já constava</Badge>}
                  <span className="ml-auto text-xs text-muted">{new Date(s.sentAt).toLocaleString('pt-BR')}{s.sentByName ? ` · ${s.sentByName}` : ''}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button icon={sent.length ? <Receipt size={16} /> : <FileText size={16} />} variant={sent.length ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>
              {sent.length ? 'Enviar outra nota' : 'Enviar para faturamento'}
            </Button>
            {sent.length === 0 && items !== null && <p className="text-sm text-muted">Nenhuma nota enviada ainda.</p>}
          </div>
        </CardBody>
      </Card>
      <BillingModal open={open} onClose={() => setOpen(false)} order={order} client={client} sent={sent} onSent={load} />
    </>
  );
};
