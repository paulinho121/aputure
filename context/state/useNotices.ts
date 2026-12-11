import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNotices, fetchTemplates, type Notice, type TemplateMap } from '../../lib/notices';

/** Com o "ao vivo" ligado as mudanças de OS já chegam sozinhas; isto é só a rede de segurança. */
const REFRESH_MS = 2 * 60_000;

/**
 * Fila de avisos ao cliente + textos das mensagens. `ordersVersion` muda quando as OS mudam (ao vivo ou não):
 * a fila é recalculada pouco depois, sem uma consulta por alteração.
 */
export function useNotices(enabled: boolean, ordersVersion: unknown) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [templates, setTemplates] = useState<TemplateMap>({});
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const reloadNotices = useCallback(async () => {
    try { const n = await fetchNotices(); if (alive.current) setNotices(n); } catch { /* sem a função no banco ainda: fila vazia */ }
  }, []);
  const reloadTemplates = useCallback(async () => {
    try { const t = await fetchTemplates(); if (alive.current) setTemplates(t); } catch { /* usa os textos padrão */ }
  }, []);

  useEffect(() => {
    if (!enabled) { setNotices([]); setTemplates({}); return; }
    void reloadTemplates();
    void reloadNotices();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void reloadNotices(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [enabled, reloadNotices, reloadTemplates]);

  useEffect(() => {
    if (!enabled) return;
    const t = window.setTimeout(() => { void reloadNotices(); }, 2000);
    return () => window.clearTimeout(t);
  }, [enabled, ordersVersion, reloadNotices]);

  return { notices, templates, reloadNotices, reloadTemplates };
}
