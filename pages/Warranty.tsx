import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, Field, Input } from '../components/ui';
import { CustomerShell, stateTone } from '../components/warranty/CustomerShell';
import { checkWarranty, daysLeft, fmtDate, STATE_LABEL, type WarrantyCheck } from '../lib/warranty';

/** Página pública: o cliente consulta a garantia pelo nº de série e vê como cadastrar o produto. */
const Warranty = () => {
  const { user } = useApp();
  const [serial, setSerial] = useState('');
  const [results, setResults] = useState<WarrantyCheck[] | null>(null);
  const [searched, setSearched] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = serial.trim();
    if (s.replace(/\s+/g, '').length < 3) { setError('Digite o número de série completo (está na etiqueta do produto).'); return; }
    setBusy(true); setError('');
    try {
      setResults(await checkWarranty(s));
      setSearched(s);
    } catch {
      setError('Não foi possível consultar agora. Tente novamente em instantes.');
    } finally { setBusy(false); }
  };

  return (
    <CustomerShell>
      <div className="mb-6 text-center">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15"><ShieldCheck size={26} aria-hidden /></span>
        <h1 className="text-2xl font-bold tracking-tight">Garantia do seu produto</h1>
        <p className="mt-1 text-sm text-muted">Consulte pelo número de série ou cadastre seu produto com a nota fiscal.</p>
      </div>

      <Card>
        <CardBody>
          <form onSubmit={submit} className="space-y-3" noValidate>
            <Field label="Número de série" error={error} hint="Fica na etiqueta do produto ou na caixa.">
              {(p) => <Input {...p} value={serial} onChange={(e) => setSerial(e.target.value)} placeholder="Ex.: SN123456" className="font-mono" autoComplete="off" />}
            </Field>
            <Button type="submit" loading={busy} icon={<Search size={16} />} className="w-full">Consultar garantia</Button>
          </form>

          {results && (
            <div className="mt-5 border-t border-line pt-5" aria-live="polite">
              {results.length === 0 ? (
                <div className="text-center">
                  <p className="font-medium">Nenhum cadastro para <span className="font-mono">{searched}</span>.</p>
                  <p className="mt-1 text-sm text-muted">Se você comprou este produto, cadastre-o com a nota fiscal para ativar a garantia.</p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {results.map((r, i) => {
                    const left = r.warrantyEnd ? daysLeft(r.warrantyEnd) : null;
                    return (
                      <li key={i} className="rounded-xl border border-line p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold">{r.brand} {r.model}</p>
                          <Badge tone={stateTone[r.state]} dot>{STATE_LABEL[r.state]}</Badge>
                        </div>
                        {r.state === 'pending' && <p className="mt-1 text-sm text-muted">O cadastro está sendo conferido pela assistência. Assim que a nota for aprovada, a garantia passa a valer.</p>}
                        {r.state === 'active' && r.warrantyEnd && <p className="mt-1 text-sm text-ink-2">Válida até <b>{fmtDate(r.warrantyEnd)}</b>{left !== null && ` · faltam ${left} dia(s)`}.</p>}
                        {r.state === 'expired' && r.warrantyEnd && <p className="mt-1 text-sm text-ink-2">Venceu em <b>{fmtDate(r.warrantyEnd)}</b>. A assistência técnica continua disponível, com orçamento.</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      <Card className="mt-4">
        <CardBody className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Comprou um produto?</h2>
            <p className="text-sm text-muted">Crie sua conta, envie a nota fiscal e acompanhe todos os seus produtos em um só lugar.</p>
          </div>
          <Link to={user ? '/minha-conta' : '/conta/entrar'} className="inline-flex h-10 shrink-0 items-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
            {user ? 'Meus produtos' : 'Cadastrar meu produto'}
          </Link>
        </CardBody>
      </Card>
    </CustomerShell>
  );
};

export default Warranty;
