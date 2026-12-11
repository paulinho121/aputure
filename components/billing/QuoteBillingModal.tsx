import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button, Modal } from '../ui';
import { buildQuoteForBilling, sendToBilling, type BillingResult } from '../../lib/billing';
import { buildQuotePdf, loadLogo, technicianFor } from '../../lib/quotePdf';
import { brl } from '../../lib/money';
import type { BillingSubmission, Client, Part, ServiceOrder } from '../../types';

/** Confere o orçamento aprovado e envia ao faturamento. Reenviar substitui o anterior (se ainda pendente lá). */
export const QuoteBillingModal = ({
  open, onClose, order, client, parts, previous, onSent,
}: { open: boolean; onClose: () => void; order: ServiceOrder; client?: Client; parts: Part[]; previous?: BillingSubmission; onSent: () => void }) => {
  const { user } = useApp();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BillingResult | null>(null);
  const [resend, setResend] = useState(false); // fixado ao abrir: o envio em andamento não muda o título
  useEffect(() => { if (open) { setResult(null); setBusy(false); setResend(!!previous); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const quote = useMemo(() => buildQuoteForBilling(order, client, parts), [order, client, parts]);
  const empty = quote.pecas.length === 0 && !quote.mao_de_obra;

  const send = async () => {
    setBusy(true);
    try {
      // O faturamento exige o PDF do orçamento: gerado aqui, com o mesmo conteúdo da impressão.
      const pdf = await buildQuotePdf({ order, client, parts, technician: technicianFor(user?.email) }, await loadLogo());
      setResult(await sendToBilling({ orderId: order.id, tipo: 'orcamento', orcamento: { ...quote, arquivo_nome: pdf.fileName, arquivo_base64: pdf.base64 } }));
    } catch (err: any) { setResult({ ok: false, error: err?.message || 'Erro inesperado.' }); }
    finally { setBusy(false); onSent(); }
  };

  const done = result?.ok === true;
  return (
    <Modal
      open={open} onClose={onClose} size="lg" title={resend ? 'Reenviar orçamento ao faturamento' : 'Enviar orçamento ao faturamento'}
      description={`${order.id} · ${order.model}${client ? ` · ${client.name}` : ''}`}
      footer={done
        ? <Button onClick={onClose}>Concluir</Button>
        : <><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={send} loading={busy} disabled={empty}>{resend ? 'Enviar atualização' : 'Enviar ao faturamento'}</Button></>}
    >
      <div className="space-y-4">
        {result && (
          <div role={done ? 'status' : 'alert'}
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${done ? 'border-green-500/40 bg-green-500/10' : 'border-red-500/40 bg-red-500/10'}`}>
            {done ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-600" aria-hidden /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-600" aria-hidden />}
            <p className="text-ink">
              {done ? (result.atualizado ? 'Orçamento atualizado: o faturamento substituiu o que estava pendente.' : 'Orçamento enviado ao faturamento.') : result.error}
              {done && result.error ? ` ${result.error}` : ''}
            </p>
          </div>
        )}

        {!done && (
          <>
            {resend && <p className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
              Este orçamento já foi enviado{previous?.revisions && previous.revisions > 1 ? ` ${previous.revisions} vezes` : ''}. Enviar de novo <b>substitui</b> o anterior enquanto ele estiver pendente no faturamento.
            </p>}
            {empty && <p role="alert" className="text-sm text-red-600">Este orçamento não tem peças nem mão de obra. Monte o orçamento antes de enviar.</p>}

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Cliente</dt><dd className="font-medium text-ink">{quote.cliente.nome}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Aprovado em</dt><dd className="font-medium text-ink">{quote.data_aprovacao.split('-').reverse().join('/')}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">CPF/CNPJ</dt><dd className="text-ink">{quote.cliente.documento ?? <span className="text-muted">não cadastrado</span>}</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Equipamento</dt><dd className="text-ink">{quote.equipamento.modelo}{quote.equipamento.numero_serie ? ` · ${quote.equipamento.numero_serie}` : ''}</dd></div>
            </dl>

            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-[11px] uppercase tracking-wide text-muted">
                  <tr><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Qtd</th><th className="px-3 py-2 text-right">Unitário</th><th className="px-3 py-2 text-right">Total</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {quote.pecas.map((p, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2 text-ink">{p.descricao}{p.codigo && <span className="ml-2 font-mono text-xs text-muted">{p.codigo}</span>}</td>
                      <td className="px-3 py-2 text-right text-ink-2">{p.quantidade}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right text-ink-2">{brl(p.valor_unitario)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right text-ink">{brl(p.valor_unitario * p.quantidade)}</td>
                    </tr>
                  ))}
                  {quote.pecas.length === 0 && <tr><td colSpan={4} className="px-3 py-2 text-muted">Sem peças neste orçamento.</td></tr>}
                  {quote.desconto_pecas_percentual > 0 && <tr><td colSpan={3} className="px-3 py-2 text-ink-2">Desconto nas peças ({quote.desconto_pecas_percentual}%)</td><td className="px-3 py-2 text-right text-ink-2">aplicado no total</td></tr>}
                  {quote.mao_de_obra && <tr><td colSpan={3} className="px-3 py-2 text-ink">Mão de obra{quote.mao_de_obra.descricao ? <span className="text-ink-2"> · {quote.mao_de_obra.descricao}</span> : ''}</td><td className="whitespace-nowrap px-3 py-2 text-right text-ink">{brl(quote.mao_de_obra.valor)}</td></tr>}
                  {quote.frete && <tr><td colSpan={3} className="px-3 py-2 text-ink">Frete{quote.frete.metodo ? <span className="text-ink-2"> · {quote.frete.metodo}</span> : ''}</td><td className="whitespace-nowrap px-3 py-2 text-right text-ink">{brl(quote.frete.valor)}</td></tr>}
                </tbody>
                <tfoot><tr className="bg-surface-2/60"><td colSpan={3} className="px-3 py-2 text-right font-semibold text-ink">Total do orçamento</td><td className="whitespace-nowrap px-3 py-2 text-right font-bold text-ink">{brl(quote.total)}</td></tr></tfoot>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
