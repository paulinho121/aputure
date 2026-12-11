import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchBillingReturns, syncPendingQuotes, type BillingReturn } from '../../lib/billing';

/** De quanto em quanto tempo o app pergunta ao faturamento sobre os orçamentos enviados (cada pergunta é uma chamada por orçamento). */
export const BILLING_SYNC_MS = 5 * 60_000;

/**
 * Orçamentos devolvidos pelo faturamento para correção (id da OS -> motivo), para o selo nas listas.
 * Com `enabled`, pergunta ao faturamento logo após entrar (e a cada 5 min / ao voltar para a aba) e
 * recarrega a lista. A leitura do selo (barata) acontece também quando o técnico reenvia o orçamento (`reload`).
 */
export function useBillingReturns(enabled: boolean) {
  const [returns, setReturns] = useState<Record<string, BillingReturn>>({});
  const busy = useRef(false);

  const reload = useCallback(async () => {
    try { setReturns(await fetchBillingReturns()); } catch { /* sem a tabela/permissão: sem selo */ }
  }, []);

  const sync = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try { await syncPendingQuotes(); await reload(); } finally { busy.current = false; }
  }, [reload]);

  useEffect(() => {
    if (!enabled) { setReturns({}); return; }
    void reload();
    let last = 0;
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      last = Date.now();
      void sync();
    };
    const first = window.setTimeout(run, 4_000);
    const timer = window.setInterval(run, BILLING_SYNC_MS);
    const onBack = () => { if (document.visibilityState === 'visible' && Date.now() - last > 2 * 60_000) run(); };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
    return () => {
      window.clearTimeout(first); window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
    };
  }, [enabled, reload, sync]);

  return { returns, reload, sync };
}
