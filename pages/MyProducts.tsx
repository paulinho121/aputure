import React, { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { FileText, PackagePlus, ShieldCheck, Trash2, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, EmptyState, confirmAction, toast } from '../components/ui';
import { CustomerShell, stateTone } from '../components/warranty/CustomerShell';
import { RegisterProductModal } from '../components/warranty/RegisterProductModal';
import {
  daysLeft, deleteMyRegistration, fetchMyRegistrations, fmtDate, invoiceUrl, STATE_LABEL, warrantyState,
} from '../lib/warranty';
import type { ProductRegistration } from '../types';

const ProductCard = ({ r, onDelete }: { r: ProductRegistration; onDelete: () => void }) => {
  const state = warrantyState(r);
  const left = r.warrantyEnd ? daysLeft(r.warrantyEnd) : null;
  const total = r.warrantyMonths ? r.warrantyMonths * 30.4 : null;
  const percent = left !== null && total ? Math.min(100, Math.max(0, Math.round(((total - left) / total) * 100))) : null;

  const openInvoice = async () => {
    try { window.open(await invoiceUrl(r.invoicePath), '_blank', 'noopener'); }
    catch (err: any) { toast.error(err?.message || 'Não foi possível abrir a nota.'); }
  };

  return (
    <Card>
      <CardBody className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-semibold">{r.brand} {r.model}</h2>
            <p className="font-mono text-xs text-muted">Série {r.serialNumber}</p>
          </div>
          <Badge tone={stateTone[state]} dot>{STATE_LABEL[state]}</Badge>
        </div>

        {state === 'active' && r.warrantyEnd && (
          <div>
            <p className="text-sm text-ink-2">Garantia até <b className="text-ink">{fmtDate(r.warrantyEnd)}</b> · faltam {left} dia(s)</p>
            {percent !== null && (
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Tempo de garantia usado" className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                <div className={`h-full rounded-full ${left! <= 30 ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${percent}%` }} />
              </div>
            )}
          </div>
        )}
        {state === 'expired' && <p className="text-sm text-ink-2">A garantia venceu em <b>{fmtDate(r.warrantyEnd)}</b>. A assistência continua disponível, com orçamento.</p>}
        {state === 'pending' && <p className="text-sm text-ink-2">Enviado em {fmtDate(r.createdAt.slice(0, 10))}. A assistência está conferindo a nota fiscal.</p>}
        {state === 'rejected' && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-500/15 dark:text-red-300">
            <b>Motivo da recusa:</b> {r.rejectReason}. Você pode excluir este cadastro e enviar de novo com os dados corrigidos.
          </p>
        )}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted sm:grid-cols-3">
          <div><dt className="inline">Compra: </dt><dd className="inline text-ink-2">{fmtDate(r.purchaseDate)}</dd></div>
          {r.store && <div><dt className="inline">Loja: </dt><dd className="inline text-ink-2">{r.store}</dd></div>}
          {r.invoiceNumber && <div><dt className="inline">NF: </dt><dd className="inline text-ink-2">{r.invoiceNumber}</dd></div>}
        </dl>

        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Button variant="secondary" size="sm" icon={<FileText size={14} />} onClick={openInvoice}>Ver nota fiscal</Button>
          <Link to={`/minha-conta/coletas?produto=${r.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink-2 hover:bg-surface-2"><Truck size={14} aria-hidden /> Solicitar coleta</Link>
          {r.status !== 'approved' && <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={onDelete}>Excluir cadastro</Button>}
        </div>
      </CardBody>
    </Card>
  );
};

/** Área do cliente: produtos cadastrados e situação da garantia de cada um. */
const MyProducts = () => {
  const { user, authLoading } = useApp();
  const [items, setItems] = useState<ProductRegistration[] | null>(null);
  const [open, setOpen] = useState(false);

  const userId = user?.id;
  const load = useCallback(async () => {
    if (!userId) return;
    try { setItems(await fetchMyRegistrations(userId)); }
    catch { toast.error('Não foi possível carregar seus produtos.'); setItems([]); }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  if (authLoading) return null;
  if (!user) return <Navigate to="/conta/entrar" replace />;

  const remove = async (r: ProductRegistration) => {
    if (!(await confirmAction({ title: 'Excluir cadastro', message: `Excluir o cadastro de ${r.brand} ${r.model} (série ${r.serialNumber})?`, danger: true, confirmLabel: 'Excluir' }))) return;
    try { await deleteMyRegistration(r.id); toast.success('Cadastro excluído.'); await load(); }
    catch (err: any) { toast.error(err?.message || 'Não foi possível excluir.'); }
  };

  return (
    <CustomerShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Meus produtos</h1>
          <p className="text-sm text-muted">Olá, {user.name}. Acompanhe a garantia de cada produto.</p>
        </div>
        <Button icon={<PackagePlus size={16} />} onClick={() => setOpen(true)}>Cadastrar produto</Button>
      </div>

      {items === null ? <p className="text-sm text-muted">Carregando…</p> : items.length === 0 ? (
        <Card><EmptyState
          icon={<ShieldCheck size={24} aria-hidden />} title="Nenhum produto cadastrado"
          description="Cadastre seu produto com a nota fiscal para ativar a garantia."
          action={<Button icon={<PackagePlus size={16} />} onClick={() => setOpen(true)}>Cadastrar meu primeiro produto</Button>}
        /></Card>
      ) : (
        <div className="space-y-4">{items.map((r) => <ProductCard key={r.id} r={r} onDelete={() => remove(r)} />)}</div>
      )}

      <RegisterProductModal open={open} onClose={() => setOpen(false)} userId={user.id} onDone={load} />
    </CustomerShell>
  );
};

export default MyProducts;
