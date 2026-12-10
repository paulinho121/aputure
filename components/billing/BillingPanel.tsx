import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileText, Receipt, Send } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Badge, Button, Card, CardBody, CardHeader } from '../ui';
import { BillingModal } from './BillingModal';
import { QuoteBillingModal } from './QuoteBillingModal';
import { canBill, canSendQuote, fetchBillingSubmissions, TIPO_LABEL } from '../../lib/billing';
import { can } from '../../lib/permissions';
import { brl } from '../../lib/money';
import type { BillingSubmission, Client, ServiceOrder } from '../../types';

/**
 * Envio da OS ao faturamento:
 *  - orçamento aprovado (peças + serviço): depois que o cliente aprova;
 *  - notas fiscais (NF-e de peças / NFS-e): quando a OS está pronta.
 */
export const BillingPanel = ({ order, client }: { order: ServiceOrder; client?: Client }) => {
  const { user, parts } = useApp();
  const [items, setItems] = useState<BillingSubmission[] | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);

  const load = useCallback(async () => {
    try { setItems(await fetchBillingSubmissions(order.id)); } catch { setItems([]); }
  }, [order.id]);
  useEffect(() => { setItems(null); void load(); }, [load]);

  const showQuote = canSendQuote(order);
  const showNotes = canBill(order.status);
  if (!can(user, 'billing.send') || (!showQuote && !showNotes)) return null;

  const all = items ?? [];
  const quote = all.find((s) => s.tipo === 'orcamento');
  const notes = all.filter((s) => s.tipo !== 'orcamento');

  return (
    <>
      <Card>
        <CardHeader title="Faturamento" description="Envie o orçamento aprovado e as notas desta OS para o sistema de faturamento." />
        <CardBody className="space-y-5">
          {showQuote && (
            <section aria-label="Orçamento" className="space-y-2">
              <h4 className="text-sm font-semibold text-ink">Orçamento aprovado</h4>
              {quote && (
                <p className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm">
                  <CheckCircle2 size={16} className="shrink-0 text-green-600" aria-hidden />
                  <span className="font-medium text-ink">Orçamento enviado</span>
                  {quote.amount != null && <span className="text-ink-2">{brl(quote.amount)}</span>}
                  {(quote.revisions ?? 1) > 1 && <Badge tone="neutral">revisão {quote.revisions}</Badge>}
                  <span className="ml-auto text-xs text-muted">{new Date(quote.sentAt).toLocaleString('pt-BR')}{quote.sentByName ? ` · ${quote.sentByName}` : ''}</span>
                </p>
              )}
              <Button icon={<Send size={16} />} variant={quote ? 'secondary' : 'primary'} onClick={() => setQuoteOpen(true)}>
                {quote ? 'Reenviar orçamento atualizado' : 'Enviar orçamento ao faturamento'}
              </Button>
              {!quote && items !== null && <p className="text-sm text-muted">O orçamento ainda não foi enviado.</p>}
            </section>
          )}

          {showNotes && (
            <section aria-label="Notas fiscais" className="space-y-2">
              <h4 className="text-sm font-semibold text-ink">Notas fiscais</h4>
              {notes.length > 0 && (
                <ul className="space-y-2" aria-label="Notas enviadas">
                  {notes.map((s) => (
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
                <Button icon={notes.length ? <Receipt size={16} /> : <FileText size={16} />} variant="secondary" onClick={() => setNotesOpen(true)}>
                  {notes.length ? 'Enviar outra nota' : 'Enviar nota fiscal'}
                </Button>
                {notes.length === 0 && items !== null && <p className="text-sm text-muted">Nenhuma nota enviada ainda.</p>}
              </div>
            </section>
          )}
        </CardBody>
      </Card>
      {showQuote && <QuoteBillingModal open={quoteOpen} onClose={() => setQuoteOpen(false)} order={order} client={client} parts={parts} previous={quote} onSent={load} />}
      {showNotes && <BillingModal open={notesOpen} onClose={() => setNotesOpen(false)} order={order} client={client} sent={notes} onSent={load} />}
    </>
  );
};
