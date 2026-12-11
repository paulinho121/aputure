import React, { useMemo, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Badge, Button, Card, CardBody, CardHeader, Textarea, confirmAction, toast } from '../ui';
import {
  DEFAULT_TEMPLATES, SAMPLE_VARS, TEMPLATE_VARS, TEMPLATE_VAR_HELP, renderTemplate, validateTemplate,
} from '../../lib/notifications';
import { resetTemplate, saveTemplate } from '../../lib/notices';
import { OrderStatus } from '../../types';

const ORDER: OrderStatus[] = [
  OrderStatus.PENDING, OrderStatus.DIAGNOSING, OrderStatus.WAITING_APPROVAL, OrderStatus.WAITING_PARTS,
  OrderStatus.WAITING_MAINTENANCE, OrderStatus.IN_REPAIR, OrderStatus.COMPLETED, OrderStatus.RETURN, OrderStatus.DELIVERED,
];

const Row = ({ status }: { status: OrderStatus }) => {
  const { messageTemplates, reloadMessageTemplates } = useApp();
  const saved = messageTemplates[status];
  const current = saved ?? DEFAULT_TEMPLATES[status];
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const text = draft ?? current;
  const error = draft !== null ? validateTemplate(draft) : null;
  const dirty = draft !== null && draft.trim() !== current.trim();
  const preview = useMemo(() => (error ? '' : renderTemplate(text, SAMPLE_VARS)), [text, error]);

  const save = async () => {
    setBusy(true);
    try {
      await saveTemplate(status, text);
      await reloadMessageTemplates();
      setDraft(null);
      toast.success(`Texto de "${status}" salvo.`);
    } catch (err: any) { toast.error(err?.message || 'Não consegui salvar o texto.'); }
    finally { setBusy(false); }
  };

  const restore = async () => {
    if (!await confirmAction({ title: 'Voltar ao texto padrão?', message: `O texto editado de "${status}" será descartado.`, confirmLabel: 'Restaurar padrão' })) return;
    setBusy(true);
    try { await resetTemplate(status); await reloadMessageTemplates(); setDraft(null); toast.success('Texto padrão restaurado.'); }
    catch (err: any) { toast.error(err?.message || 'Não consegui restaurar.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="border-t border-line px-5 py-4 first:border-t-0">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">{status}</h3>
        {saved ? <Badge tone="brand">Editado</Badge> : <Badge>Padrão</Badge>}
      </div>
      <Textarea value={text} onChange={(e) => setDraft(e.target.value)} rows={4} aria-label={`Texto da mensagem para ${status}`} />
      {error ? <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>
        : <p className="mt-1.5 rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-2"><span className="font-semibold">Como o cliente vê: </span>{preview}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" icon={<Save size={14} />} onClick={save} loading={busy} disabled={!dirty || !!error}>Salvar texto</Button>
        {saved && <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={restore} disabled={busy}>Restaurar padrão</Button>}
        {draft !== null && <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>Descartar alterações</Button>}
      </div>
    </div>
  );
};

/** Textos das mensagens ao cliente por situação da OS (só o administrador edita). */
export const TemplatesEditor = () => (
  <Card>
    <CardHeader title="Textos das mensagens" description="É o texto que já vem pronto ao avisar o cliente. A equipe ainda pode ajustá-lo antes de enviar." />
    <CardBody>
      <p className="mb-3 text-xs text-muted">
        Variáveis que o sistema troca pelos dados da OS:{' '}
        {TEMPLATE_VARS.map((v) => <code key={v} title={TEMPLATE_VAR_HELP[v]} className="mr-1.5 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink">{`{${v}}`}</code>)}
      </p>
    </CardBody>
    {ORDER.map((s) => <Row key={s} status={s} />)}
  </Card>
);
