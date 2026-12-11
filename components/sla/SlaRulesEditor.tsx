import React, { useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Badge, Button, Card, CardHeader, Input, StatusBadge, toast } from '../ui';
import { DEFAULT_SLA_DAYS, SLA_STATUSES, limitFor, resetSlaRule, saveSlaRule } from '../../lib/sla';
import type { OrderStatus } from '../../types';

const Row = ({ status }: { status: OrderStatus }) => {
  const { slaRules, reloadSlaRules } = useApp();
  const customized = status in slaRules;
  const current = limitFor(status, slaRules);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const text = draft ?? (current == null ? '' : String(current));
  const n = text.trim() === '' ? null : Number(text);
  const invalid = draft !== null && n !== null && (!Number.isInteger(n) || n < 1 || n > 90);
  const dirty = draft !== null && n !== current && !invalid;

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); await reloadSlaRules(); setDraft(null); toast.success(ok); }
    catch (err: any) { toast.error(err?.message || 'Não consegui salvar o prazo.'); }
    finally { setBusy(false); }
  };

  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 first:border-t-0">
      <div className="flex min-w-[11rem] flex-1 items-center gap-2"><StatusBadge status={status} />{customized && <Badge tone="brand">Ajustado</Badge>}</div>
      <label className="flex items-center gap-2 text-sm text-ink-2">
        Prazo
        <Input
          type="number" min={1} max={90} inputMode="numeric" className="w-20" aria-label={`Prazo em dias para ${status}`} invalid={invalid}
          placeholder="—" value={text} onChange={(e) => setDraft(e.target.value)}
        />
        dias
      </label>
      <div className="flex gap-2">
        <Button size="sm" icon={<Save size={14} />} loading={busy} disabled={!dirty} onClick={() => run(() => saveSlaRule(status, n), `Prazo de "${status}" salvo.`)}>Salvar</Button>
        {customized && <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} disabled={busy} onClick={() => run(() => resetSlaRule(status), 'Prazo padrão restaurado.')}>Padrão ({DEFAULT_SLA_DAYS[status]} d)</Button>}
      </div>
      {draft !== null && n === null && <p className="basis-full text-xs text-muted">Em branco = sem prazo nesta situação.</p>}
      {invalid && <p role="alert" className="basis-full text-xs text-red-600">Use um número inteiro de 1 a 90.</p>}
    </li>
  );
};

/** Prazo, em dias, de cada situação (só o administrador edita). */
export const SlaRulesEditor = () => (
  <Card>
    <CardHeader title="Prazos por situação" description="Quantos dias uma OS pode ficar em cada situação. Passou de 75% do prazo: aparece como 'vence em…'; passou do prazo: 'atrasada'." />
    <ul>{SLA_STATUSES.map((s) => <Row key={s} status={s} />)}</ul>
  </Card>
);
