import React, { useState } from 'react';
import { Plus, Trash2, Wrench, AlertTriangle, DollarSign, Package } from 'lucide-react';
import {
  Button, IconButton, Field, Input, Select, Textarea, Card, CardHeader, CardBody, Stat,
  Badge, StatusBadge, Modal, ConfirmDialog, toast, PageHeader, EmptyState, Skeleton,
} from '../components/ui';
import { OrderStatus } from '../types';

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mb-8">
    <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">{title}</h2>
    {children}
  </section>
);

/** Galeria do sistema de design (somente em desenvolvimento): /#/kit */
const DesignKit = () => {
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState(false);

  return (
    <div>
      <PageHeader
        title="Sistema de design"
        description="Componentes base que as telas vão usar na fase 3."
        actions={<Button icon={<Plus size={16} />}>Nova OS</Button>}
      />

      <Section title="Indicadores">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="OS abertas" value="24" hint="3 aguardando aprovação" icon={<Wrench size={20} />} />
          <Stat label="Faturamento do mês" value="R$ 18.420,00" icon={<DollarSign size={20} />} tone="blue" />
          <Stat label="Estoque baixo" value="7 peças" hint="abaixo do mínimo" icon={<Package size={20} />} tone="amber" />
          <Stat label="Em atraso" value="2" icon={<AlertTriangle size={20} />} tone="red" />
        </div>
      </Section>

      <Section title="Botões">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primário</Button>
          <Button variant="secondary">Secundário</Button>
          <Button variant="ghost">Fantasma</Button>
          <Button variant="danger" icon={<Trash2 size={16} />}>Excluir</Button>
          <Button loading>Salvando</Button>
          <Button disabled>Desabilitado</Button>
          <Button size="sm">Pequeno</Button>
          <Button size="lg">Grande</Button>
          <IconButton label="Excluir peça"><Trash2 size={18} /></IconButton>
        </div>
      </Section>

      <Section title="Estados da OS">
        <div className="flex flex-wrap gap-2">
          {Object.values(OrderStatus).map((s) => (
            <StatusBadge key={s} status={s} />
          ))}
          <Badge tone="brand">Garantia</Badge>
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Formulário">
          <Card>
            <CardHeader title="Novo cliente" description="Campos com * são obrigatórios" />
            <CardBody className="space-y-4">
              <Field label="Nome" required>{(p) => <Input placeholder="Nome completo" {...p} />}</Field>
              <Field label="E-mail" error="Informe um e-mail válido">
                {({ 'aria-invalid': ai, ...p }) => <Input defaultValue="joao@" invalid={!!ai} aria-invalid={ai} {...p} />}
              </Field>
              <Field label="Tipo" hint="Define o documento exigido">
                {(p) => (
                  <Select {...p}>
                    <option>Pessoa física</option>
                    <option>Empresa</option>
                  </Select>
                )}
              </Field>
              <Field label="Observações">{(p) => <Textarea placeholder="Opcional" {...p} />}</Field>
            </CardBody>
          </Card>
        </Section>

        <Section title="Feedback e carregamento">
          <Card>
            <CardBody className="space-y-5">
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => toast.success('Orçamento salvo.')}>Toast sucesso</Button>
                <Button variant="secondary" onClick={() => toast.error('Não foi possível salvar a OS.')}>Toast erro</Button>
                <Button variant="secondary" onClick={() => toast.info('Sincronizando estoque…')}>Toast info</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setModal(true)}>Abrir modal</Button>
                <Button variant="danger" onClick={() => setConfirm(true)}>Confirmar exclusão</Button>
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-10 w-full" />
              </div>
            </CardBody>
          </Card>
          <Card className="mt-6">
            <EmptyState
              title="Nenhuma ordem encontrada"
              description="Ajuste os filtros ou crie uma nova ordem de serviço."
              action={<Button size="sm" icon={<Plus size={14} />}>Nova OS</Button>}
            />
          </Card>
        </Section>
      </div>

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title="Editar peça"
        description="As alterações valem para o estoque inteiro."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(false)}>Cancelar</Button>
            <Button onClick={() => { setModal(false); toast.success('Peça atualizada.'); }}>Salvar</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Nome">{(p) => <Input defaultValue="Fonte 24V" {...p} />}</Field>
          <Field label="Quantidade">{(p) => <Input type="number" defaultValue={8} {...p} />}</Field>
          <Button variant="secondary" size="sm" onClick={() => toast.error('Não foi possível salvar a peça.')}>
            Simular falha ao salvar
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirm}
        danger
        title="Excluir 3 peças?"
        message="Esta ação não pode ser desfeita. O histórico das ordens que usaram essas peças é mantido."
        confirmLabel="Excluir"
        onCancel={() => setConfirm(false)}
        onConfirm={() => { setConfirm(false); toast.success('3 peças excluídas.'); }}
      />
    </div>
  );
};

export default DesignKit;
