import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, Field, IconButton, Input, Modal, Textarea, confirmAction, toast } from '../ui';
import { deleteTemplate, fetchTemplates, parseTemplateText, saveTemplate, templateToText } from '../../lib/workshop';
import type { RepairTemplate } from '../../types';

interface Draft { id?: string; name: string; description: string; text: string }
const empty: Draft = { name: '', description: '', text: 'Diagnóstico | Inspeção visual\nReparo | Troca de peças\nTestes | Teste final de funcionamento\nEntrega | Laudo técnico preenchido' };

/** Gerencia os roteiros (modelos de passo a passo) que o técnico aplica nas OS. */
export const TemplatesModal = ({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged?: () => void }) => {
  const [list, setList] = useState<RepairTemplate[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setList(await fetchTemplates()); } catch (err: any) { toast.error('Não foi possível carregar os roteiros: ' + (err?.message || err)); }
  }, []);
  useEffect(() => { if (open) { setDraft(null); void load(); } }, [open, load]);

  const steps = draft ? parseTemplateText(draft.text) : [];

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) return toast.error('Dê um nome ao roteiro.');
    if (steps.length === 0) return toast.error('Inclua pelo menos uma etapa.');
    setSaving(true);
    try {
      await saveTemplate({ id: draft.id, name: draft.name.trim(), description: draft.description.trim(), steps });
      toast.success('Roteiro salvo.');
      setDraft(null);
      await load();
      onChanged?.();
    } catch (err: any) {
      toast.error('Erro ao salvar o roteiro: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (t: RepairTemplate) => {
    if (!(await confirmAction({ title: 'Excluir roteiro', message: `Excluir o roteiro "${t.name}"? As OS que já o usam não são afetadas.`, danger: true, confirmLabel: 'Excluir' }))) return;
    try { await deleteTemplate(t.id); await load(); onChanged?.(); } catch (err: any) { toast.error('Erro ao excluir: ' + (err?.message || err)); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Roteiros de reparo" description="Modelos de passo a passo que você aplica em cada OS." size="lg"
      footer={draft ? (
        <>
          <Button variant="ghost" onClick={() => setDraft(null)}>Voltar</Button>
          <Button onClick={save} loading={saving}>Salvar roteiro</Button>
        </>
      ) : <Button variant="secondary" onClick={onClose}>Fechar</Button>}
    >
      {draft ? (
        <div className="space-y-4">
          <Field label="Nome" required>{(p) => <Input {...p} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} />}</Field>
          <Field label="Descrição">{(p) => <Input {...p} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={200} />}</Field>
          <Field label="Etapas" hint="Uma por linha: Fase | Título | dica (opcional). Termine o título com ? para etapa opcional. Fases: Diagnóstico, Reparo, Testes, Entrega.">
            {(p) => <Textarea {...p} rows={12} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} className="font-mono text-xs" />}
          </Field>
          <p className="text-xs text-muted">{steps.length} etapa(s) reconhecida(s), {steps.filter((s) => s.required === false).length} opcional(is).</p>
        </div>
      ) : (
        <div className="space-y-2">
          {list.map((t) => (
            <div key={t.id} className="flex items-center gap-3 rounded-lg border border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{t.name}</p>
                <p className="truncate text-xs text-muted">{t.steps.length} etapas{t.description ? ` · ${t.description}` : ''}</p>
              </div>
              <IconButton label={`Editar ${t.name}`} onClick={() => setDraft({ id: t.id, name: t.name, description: t.description ?? '', text: templateToText(t.steps) })}><Pencil size={16} /></IconButton>
              <IconButton label={`Excluir ${t.name}`} onClick={() => remove(t)}><Trash2 size={16} className="text-red-500" /></IconButton>
            </div>
          ))}
          {list.length === 0 && <p className="py-6 text-center text-sm text-muted">Nenhum roteiro ainda.</p>}
          <Button variant="secondary" icon={<Plus size={16} />} onClick={() => setDraft(empty)} className="mt-2">Novo roteiro</Button>
        </div>
      )}
    </Modal>
  );
};
