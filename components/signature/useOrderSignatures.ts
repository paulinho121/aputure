import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSignatures } from '../../lib/signatures';
import type { OrderSignature } from '../../types';

/** Assinaturas da OS aberta (as imagens não vão para a lista geral: só carregam quando a OS é aberta). */
export function useOrderSignatures(orderId?: string) {
  const [signatures, setSignatures] = useState<OrderSignature[]>([]);
  const [loaded, setLoaded] = useState(false);
  const current = useRef(orderId);
  current.current = orderId;

  const reload = useCallback(async () => {
    const id = current.current;
    if (!id) { setSignatures([]); setLoaded(false); return; }
    try {
      const s = await fetchSignatures(id);
      if (current.current === id) { setSignatures(s); setLoaded(true); }
    } catch {
      // Sem a tabela no banco ainda (migração não rodada): a OS funciona normalmente, só sem assinatura.
      if (current.current === id) { setSignatures([]); setLoaded(true); }
    }
  }, []);

  useEffect(() => { setSignatures([]); setLoaded(false); void reload(); }, [orderId, reload]);

  return {
    signatures, loaded, reload,
    entry: signatures.find((s) => s.kind === 'entry'),
    delivery: signatures.find((s) => s.kind === 'delivery'),
  };
}
