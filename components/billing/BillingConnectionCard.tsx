import React, { useState } from 'react';
import { CheckCircle2, Plug, XCircle } from 'lucide-react';
import { Button, Card, CardBody, CardHeader } from '../ui';
import { testBillingConnection } from '../../lib/billing';

/** Teste de conexão com o sistema de faturamento (não cria nenhuma nota). */
export const BillingConnectionCard = () => {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; error?: string } | null>(null);

  const test = async () => {
    setBusy(true); setResult(null);
    try { setResult(await testBillingConnection()); }
    catch (err: any) { setResult({ ok: false, error: err?.message || 'Não foi possível testar.' }); }
    finally { setBusy(false); }
  };

  return (
    <Card className="mb-6">
      <CardHeader title="Integração com o faturamento" description="Confere se o endereço e o segredo estão corretos. Não envia nenhuma nota." />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" icon={<Plug size={16} />} onClick={test} loading={busy}>Testar conexão</Button>
          {result && (result.ok
            ? <p role="status" className="flex items-center gap-1.5 text-sm text-green-700 dark:text-green-400"><CheckCircle2 size={16} aria-hidden /> Conectado ao faturamento.</p>
            : <p role="alert" className="flex items-center gap-1.5 text-sm text-red-600"><XCircle size={16} aria-hidden /> {result.error}</p>)}
        </div>
        <p className="text-xs text-muted">O endereço e o segredo ficam só no servidor (variáveis <code>FATURAMENTO_AT_URL</code> e <code>FATURAMENTO_AT_SECRET</code> na Vercel).</p>
      </CardBody>
    </Card>
  );
};
