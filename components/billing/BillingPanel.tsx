import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, FileText, Receipt, RefreshCw, Send } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Badge, Button, Card, CardBody, CardHeader, toast } from '../ui';
import { BillingModal } from './BillingModal';
import { QuoteBillingModal } from './QuoteBillingModal';
import { canBill, canSendQuote, checkQuoteNf, downloadNfXml, fetchBillingSubmissions, fetchNfFile, TIPO_LABEL } from '../../lib/billing';
import { can } from '../../lib/permissions';
import { brl } from '../../lib/money';
import type { BillingSubmission, Client, ServiceOrder } from '../../types';

/**
 * Envio da OS ao faturamento:
 *  - orçamento aprovado (peças + serviço): depois que o cliente aprova;
 *  - notas fiscais (NF-e de peças / NFS-e): quando a OS está pronta.
 */
export const BillingPanel = ({ order, client }: { order: ServiceOrder; client?: Client }) => {
  const { user, parts, reloadBillingReturns } = useApp();
  const [items, setItems] = useState<BillingSubmission[] | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);

  const load = useCallback(async () => {
    try { setItems(await fetchBillingSubmissions(order.id)); } catch { setItems([]); }
  }, [order.id]);
  useEffect(() => { setItems(null); void load(); }, [load]);

  const showQuote = canSendQuote(order);
  const showNotes = canBill(order.status);
  const allowed = can(user, 'billing.send') && (showQuote || showNotes);

  const all = items ?? [];
  const quote = all.find((s) => s.tipo === 'orcamento');
  const notes = all.filter((s) => s.tipo !== 'orcamento');

  // NF devolvida pelo faturamento: confere uma vez ao abrir (em silêncio) e quando a equipe pede.
  const [nfBusy, setNfBusy] = useState(false);
  const [nfNote, setNfNote] = useState('');
  const asked = useRef('');
  const checkNf = useCallback(async (silent: boolean) => {
    setNfBusy(true); setNfNote('');
    try {
      const r = await checkQuoteNf(order.id);
      if (r.ok && r.returned) { await Promise.all([load(), reloadBillingReturns()]); setNfNote(`Devolvido pelo faturamento para correção: ${r.returnReason ?? 'sem motivo informado'}. Corrija o orçamento e reenvie.`); }
      else if (r.ok && r.found) { await load(); if (!silent) toast.success('NF emitida: XML arquivado nesta OS.'); }
      else if (r.ok) setNfNote('Ainda sem NF: o faturista não anexou o XML. Tente de novo mais tarde.');
      else if (!silent) setNfNote(r.error ?? 'Não consegui consultar o faturamento.');
    } catch (err: any) { if (!silent) setNfNote(err?.message || 'Não consegui consultar o faturamento.'); }
    finally { setNfBusy(false); }
  }, [order.id, load, reloadBillingReturns]);
  const pendingNf = !!quote && !quote.nfAt;
  useEffect(() => {
    if (!allowed || !pendingNf || asked.current === order.id) return;
    asked.current = order.id; void checkNf(true);
  }, [allowed, pendingNf, order.id, checkNf]);

  const downloadNf = async () => {
    try {
      const f = quote ? await fetchNfFile(quote.externalId) : null;
      if (!f) { toast.error('O XML desta NF não está arquivado.'); return; }
      downloadNfXml(f);
    } catch (err: any) { toast.error(err?.message || 'Não consegui baixar o XML.'); }
  };

  if (!allowed) return null;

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
              {quote?.nfAt && (
                <p className="flex flex-wrap items-center gap-2 rounded-lg border border-green-500/40 bg-green-500/10 px-3 py-2 text-sm">
                  <Receipt size={16} className="shrink-0 text-green-600" aria-hidden />
                  <span className="font-medium text-ink">NF emitida{quote.nfNumero ? ` nº ${quote.nfNumero}` : ''}</span>
                  <span className="text-xs text-muted">XML arquivado em {new Date(quote.nfAt).toLocaleDateString('pt-BR')}</span>
                  <Button size="sm" variant="secondary" icon={<Download size={14} />} onClick={downloadNf} className="ml-auto">Baixar XML</Button>
                </p>
              )}
              {quote && !quote.nfAt && (
                <div className="flex flex-wrap items-center gap-3">
                  <Button size="sm" variant="secondary" icon={<RefreshCw size={14} />} loading={nfBusy} onClick={() => checkNf(false)}>Verificar NF</Button>
                  <p className="text-sm text-muted" role="status">{nfNote || 'A NF aparece aqui depois que o faturista emitir e anexar o XML.'}</p>
                </div>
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
