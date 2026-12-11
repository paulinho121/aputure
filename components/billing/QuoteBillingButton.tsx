import React, { useCallback, useEffect, useState } from 'react';
import { Landmark } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button } from '../ui';
import { QuoteBillingModal } from './QuoteBillingModal';
import { canSendQuote, fetchBillingSubmissions } from '../../lib/billing';
import { can } from '../../lib/permissions';
import type { BillingSubmission, Client, ServiceOrder } from '../../types';

/**
 * Botão "Enviar p/ faturamento" do orçamento. Só aparece com permissão e depois que o cliente aprovou
 * (garantia não é faturada). `beforeOpen` deixa a tela salvar o que está sendo editado antes de conferir:
 * se devolver false, o envio não abre.
 */
export const QuoteBillingButton = ({
  order, client, beforeOpen, className,
}: { order: ServiceOrder; client?: Client; beforeOpen?: () => Promise<boolean>; className?: string }) => {
  const { user, parts, reloadBillingReturns } = useApp();
  const [previous, setPrevious] = useState<BillingSubmission | undefined>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const allowed = can(user, 'billing.send') && canSendQuote(order);
  const load = useCallback(async () => {
    try { setPrevious((await fetchBillingSubmissions(order.id)).find((s) => s.tipo === 'orcamento')); } catch { setPrevious(undefined); }
  }, [order.id]);
  useEffect(() => { setPrevious(undefined); if (allowed) void load(); }, [allowed, load]);

  if (!allowed) return null;

  const start = async () => {
    setBusy(true);
    try {
      if (beforeOpen && !(await beforeOpen())) return;
      setOpen(true);
    } finally { setBusy(false); }
  };

  return (
    <>
      <Button variant={previous ? 'secondary' : 'primary'} icon={<Landmark size={16} />} onClick={start} loading={busy} className={className}>
        {previous ? 'Reenviar p/ faturamento' : 'Enviar p/ faturamento'}
      </Button>
      <QuoteBillingModal open={open} onClose={() => setOpen(false)} order={order} client={client} parts={parts} previous={previous} onSent={() => { void load(); void reloadBillingReturns(); }} />
    </>
  );
};
