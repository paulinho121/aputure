import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchSlaRules, fetchStatusSince, slaInfo, type SlaInfo, type SlaRules } from '../../lib/sla';
import type { ServiceOrder } from '../../types';

const REFRESH_MS = 2 * 60_000;
const TICK_MS = 5 * 60_000;

/**
 * Prazos das OS em aberto. A "data desde que está na situação" vem do banco (uma consulta leve, refeita quando as OS mudam);
 * o atraso é calculado aqui, e recalculado de tempos em tempos para o selo "venceu" aparecer sem recarregar a página.
 */
export function useSla(enabled: boolean, orders: ServiceOrder[]) {
  const [since, setSince] = useState<Record<string, { status: string; since: string }>>({});
  const [rules, setRules] = useState<SlaRules>({});
  const [now, setNow] = useState(() => Date.now());
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const reloadSince = useCallback(async () => {
    try { const s = await fetchStatusSince(); if (alive.current) setSince(s); } catch { /* sem a função no banco ainda: sem selos */ }
  }, []);
  const reloadRules = useCallback(async () => {
    try { const r = await fetchSlaRules(); if (alive.current) setRules(r); } catch { /* usa os prazos padrão */ }
  }, []);

  useEffect(() => {
    if (!enabled) { setSince({}); setRules({}); return; }
    void reloadRules(); void reloadSince();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void reloadSince(); }, REFRESH_MS);
    return () => window.clearInterval(t);
  }, [enabled, reloadSince, reloadRules]);

  useEffect(() => {
    if (!enabled) return;
    const t = window.setTimeout(() => { void reloadSince(); }, 2000);
    return () => window.clearTimeout(t);
  }, [enabled, orders, reloadSince]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(t);
  }, []);

  const orderSla = useMemo(() => {
    const out: Record<string, SlaInfo> = {};
    for (const o of orders) {
      const s = since[o.id];
      // Se a situação mudou e a consulta ainda não voltou, melhor não mostrar selo errado.
      if (!s || s.status !== o.status) continue;
      const info = slaInfo(o.status, s.since, rules, now);
      if (info) out[o.id] = info;
    }
    return out;
  }, [orders, since, rules, now]);

  return { orderSla, slaRules: rules, reloadSlaRules: reloadRules, reloadSla: reloadSince };
}
