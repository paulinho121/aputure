import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { can, isStaffRole } from '../lib/permissions';
import { Search, Plus, ClipboardList, Camera, CheckSquare, Printer, Trash2, Pencil, MessageCircle, CreditCard, Banknote, QrCode, Wallet, FileText, Send, ClipboardCheck, History, Tag } from 'lucide-react';
import { OrderStatus, ServiceOrder } from '../types';
import ClientSearch from '../components/ClientSearch';
import { orderBreakdown, brl } from '../lib/money';
import { nextDocumentId } from '../lib/documents';
import { QRCodeSVG } from 'qrcode.react';
import { toast, confirmAction, ModalShell } from '../components/ui';
import { OrderTimeline } from '../components/workshop/OrderTimeline';
import { LockedOrderBanner } from '../components/workshop/LockedOrderBanner';
import { BillingReturnBanner } from '../components/billing/BillingReturnBanner';
import { isOrderLocked } from '../lib/orderLock';
import { WarrantyHint } from '../components/warranty/WarrantyHint';
import { NotifyClient } from '../components/workshop/NotifyClient';
import { BillingPanel } from '../components/billing/BillingPanel';
import { OrderPhotoPanel, PendingPhotosField, useOrderPhotos, type PendingPhoto } from '../components/photos/OrderPhotos';
import { uploadPrepared } from '../lib/photos';
import { SignaturesPanel } from '../components/signature/SignaturesPanel';
import { SignatureModal } from '../components/signature/SignatureModal';
import { SignaturePad, type SignaturePadHandle } from '../components/signature/SignaturePad';
import { useOrderSignatures } from '../components/signature/useOrderSignatures';
import { LabelDialog } from '../components/workshop/LabelDialog';
import { OrderFilterBar } from '../components/orders/OrderFilterBar';
import { OrderStatusCard } from '../components/orders/OrderStatusCard';
import { ActionMenu, type ActionItem } from '../components/ui/ActionMenu';
import { nextStep } from '../lib/orderFlow';
import { canBill, canSendQuote } from '../lib/billing';
import { OrderList } from '../components/orders/OrderList';
import { countByFilter, DEFAULT_FILTER, filterOrders, parseFilter, type OrderFilter } from '../lib/orderFilters';
import { isValidSignatureImage, signOrder } from '../lib/signatures';

type DetailTab = 'resumo' | 'midia' | 'faturamento' | 'historico';

const ServiceOrders = () => {
  const navigate = useNavigate();
  const { user, orders, clients, settings, addOrder, updateOrder, deleteOrder, orderSla } = useApp();
  const [searchTerm, setSearchTerm] = useState('');
  const [params, setParams] = useSearchParams();
  const filter = parseFilter(params.get('filtro'));
  const changeFilter = (f: OrderFilter) => setParams(f === DEFAULT_FILTER ? {} : { filtro: f }, { replace: true });

  // Modal States
  const [showNewModal, setShowNewModal] = useState(false);
  // Fotos tiradas na entrada: esperam (já comprimidas) até a OS ser salva.
  const [entryPhotos, setEntryPhotos] = useState<PendingPhoto[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<ServiceOrder | null>(null);
  const orderPhotos = useOrderPhotos(selectedOrder?.id);
  const canPhoto = isStaffRole(user?.role);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [pendingStatus, setPendingStatus] = useState<OrderStatus | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editOrder, setEditOrder] = useState<ServiceOrder | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('');
  const [installments, setInstallments] = useState(1);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [labelOpen, setLabelOpen] = useState(false);
  // Logo depois de criar a OS, oferece a assinatura de entrada (pode pular).
  const [signAfterCreate, setSignAfterCreate] = useState<{ orderId: string; clientName?: string } | null>(null);
  const sigs = useOrderSignatures(selectedOrder?.id);
  const canSign = can(user, 'signature.collect');
  const deliveryPad = useRef<SignaturePadHandle>(null);
  const [deliverySigner, setDeliverySigner] = useState<string | null>(null);
  const [deliveryInk, setDeliveryInk] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('resumo');
  const [historyKey, setHistoryKey] = useState(0);
  useEffect(() => { setDetailTab('resumo'); setNotifyOpen(false); setLabelOpen(false); }, [selectedOrder?.id]);
  // A janela aberta acompanha a OS ao vivo (outra pessoa mudou o status, o administrador reabriu a OS entregue...).
  // Durante a edição não mexe: o que a pessoa está digitando não pode ser trocado por baixo dela.
  useEffect(() => {
    setSelectedOrder((cur) => {
      if (!cur || isEditing) return cur;
      return orders.find((o) => o.id === cur.id) ?? cur;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);
  const locked = isOrderLocked(selectedOrder);

  // A OS aberta vai na URL (?os=OS-...): dá para mandar o link, recarregar sem perder a tela e o botão Voltar fecha o detalhe.
  const osParam = params.get('os');
  const lastSyncedId = useRef<string | null>(null);
  useEffect(() => {
    if (!osParam) { setSelectedOrder(null); return; }
    const found = orders.find((o) => o.id === osParam);
    if (found) setSelectedOrder((cur) => (cur?.id === found.id ? cur : found));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [osParam, orders.length > 0]);
  useEffect(() => {
    // Só age quando a OS aberta MUDOU. Assim o link recém-aberto (OS ainda carregando) não é apagado.
    const id = selectedOrder?.id ?? null;
    if (id === lastSyncedId.current) return;
    lastSyncedId.current = id;
    if (id === osParam) return;
    setParams((prev) => { const n = new URLSearchParams(prev); if (id) n.set('os', id); else n.delete('os'); return n; }, { replace: !id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOrder?.id]);

  // New Order State
  const [newOrder, setNewOrder] = useState<Partial<ServiceOrder>>({
    model: '', serialNumber: '', condition: '', faultDescription: '', accessories: [], serviceType: 'Paid'
  });
  const [selectedClientId, setSelectedClientId] = useState('');
  const [accessoryInput, setAccessoryInput] = useState('');

  const commonAccessories = ['Fonte', 'Cabo AC', 'Refletor', 'Case', 'Control Box', 'Head Cable'];

  /** Fechar sem salvar descarta também as fotos tiradas (não podem ir parar na próxima OS). */
  const closeNew = () => { setShowNewModal(false); setEntryPhotos([]); };

  const handleAddAccessory = (acc: string) => {
    const current = newOrder.accessories || [];
    if (current.includes(acc)) {
      setNewOrder({ ...newOrder, accessories: current.filter(a => a !== acc) });
    } else {
      setNewOrder({ ...newOrder, accessories: [...current, acc] });
    }
  };



  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientId) {
      toast.error('Selecione um cliente');
      return;
    }

    if (entryPhotos.length === 0) {
      const go = await confirmAction({
        message: 'Nenhuma foto do produto foi tirada. As fotos da entrada protegem a oficina e o cliente em caso de dúvida. Criar a OS mesmo assim?',
        confirmLabel: 'Criar sem fotos',
      });
      if (!go) return;
    }

    try {
      let id: string;
      try {
        id = await nextDocumentId('OS');
      } catch (err) {
        console.error('Error generating OS number:', err);
        toast.error('Erro ao gerar número da OS. Tente novamente.');
        return;
      }

      const order: ServiceOrder = {
        id,
        clientId: selectedClientId,
        model: newOrder.model!,
        serialNumber: newOrder.serialNumber!,
        condition: newOrder.condition!,
        faultDescription: newOrder.faultDescription!,
        accessories: newOrder.accessories || [],
        entryDate: new Date().toISOString(),
        status: OrderStatus.PENDING,
        serviceType: newOrder.serviceType || 'Paid',
        items: [],
        laborCost: 0,
        photos: []
      };
      // Só fecha o formulário se a OS realmente foi salva (o erro já é exibido).
      const saved = await addOrder(order);
      if (!saved) return;
      // As fotos só podem ser gravadas depois que a OS existe. Se alguma falhar, a OS fica e a foto pode ser anexada de novo.
      if (entryPhotos.length) {
        let failed = 0;
        for (const p of entryPhotos) {
          try { await uploadPrepared(id, p.prepared, { kind: 'entry' }); } catch (err) { failed++; console.error('Falha ao enviar foto de entrada:', err); }
        }
        if (failed) toast.error(`A OS ${id} foi criada, mas ${failed} foto(s) não foram enviadas. Anexe-as de novo no detalhe da OS.`);
      }
      setEntryPhotos([]);
      if (canSign) setSignAfterCreate({ orderId: id, clientName: clients.find((c) => c.id === selectedClientId)?.name });
      setShowNewModal(false);
      setNewOrder({ model: '', serialNumber: '', condition: '', faultDescription: '', accessories: [], serviceType: 'Paid' });
      setSelectedClientId('');
    } catch (err) {
      console.error('Unexpected error creating order:', err);
      toast.error('Erro inesperado ao criar OS.');
    }
  };

  const handleStatusChange = (status: OrderStatus) => {
    if (selectedOrder) {
      // If changing to DELIVERED, show invoice modal
      if (status === OrderStatus.DELIVERED) {
        setPendingStatus(status);
        setShowInvoiceModal(true);
      } else {
        // For other statuses, update immediately
        const updated = { ...selectedOrder, status };
        updateOrder(updated);
        setSelectedOrder(updated);
        // If we are editing, keep the edit state in sync
        if (isEditing && editOrder) {
          setEditOrder({ ...editOrder, status });
        }
      }
    }
  };

  const handleStartEdit = () => {
    setEditOrder({ ...selectedOrder! });
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditOrder(null);
  };

  const handleSaveEdit = async () => {
    if (!editOrder) return;
    try {
      // Só sai do modo de edição se o banco aceitou (o erro já é exibido).
      const saved = await updateOrder(editOrder);
      if (!saved) return;
      setSelectedOrder(editOrder);
      setIsEditing(false);
      setEditOrder(null);
    } catch (err) {
      console.error('Error saving order edits:', err);
      toast.error('Erro ao salvar as alterações da OS.');
    }
  };

  const handleEditAccessory = (acc: string) => {
    if (!editOrder) return;
    const current = editOrder.accessories || [];
    let newAccessories;
    if (current.includes(acc)) {
      newAccessories = current.filter(a => a !== acc);
    } else {
      newAccessories = [...current, acc];
    }
    setEditOrder({ ...editOrder, accessories: newAccessories });
  };

  const handleInvoiceSubmit = async () => {
    if (!invoiceNumber.trim()) {
      toast.error('Por favor, digite o número da nota fiscal.');
      return;
    }
    if (!selectedPaymentMethod) {
      toast.error('Por favor, selecione a forma de pagamento.');
      return;
    }

    if (selectedOrder && pendingStatus && orderPhotos.photos.every((p) => p.kind !== 'exit')) {
      const go = await confirmAction({
        message: 'Nenhuma foto da saída foi tirada. Fotografar o produto e os acessórios na entrega evita discussão depois. Entregar mesmo assim?',
        confirmLabel: 'Entregar sem fotos',
      });
      if (!go) return;
    }

    // Assinatura de recebimento: colhida antes de entregar (depois da entrega a OS vira somente leitura).
    if (selectedOrder && pendingStatus && canSign && !sigs.delivery) {
      const png = deliveryPad.current?.toPng();
      const clientName = clients.find((c) => c.id === selectedOrder.clientId)?.name ?? '';
      if (png && isValidSignatureImage(png)) {
        try { await signOrder(selectedOrder.id, 'delivery', deliverySigner ?? clientName, png); await sigs.reload(); }
        catch (err: any) { toast.error(err?.message || 'Não consegui registrar a assinatura de recebimento.'); return; }
      } else {
        const go = await confirmAction({
          message: 'O cliente não assinou o recebimento. A assinatura na entrega protege a empresa de contestações. Entregar mesmo assim?',
          confirmLabel: 'Entregar sem assinatura',
        });
        if (!go) return;
      }
    }

    if (selectedOrder && pendingStatus) {
      const finalPaymentMethod = selectedPaymentMethod === 'Cartão de Crédito' ? `${selectedPaymentMethod} (${installments}x)` : selectedPaymentMethod;
      const updated = {
        ...selectedOrder,
        status: pendingStatus,
        invoiceNumber: invoiceNumber.trim(),
        paymentMethod: finalPaymentMethod
      };
      updateOrder(updated);
      setSelectedOrder(updated);
      setShowInvoiceModal(false);
      setInvoiceNumber('');
      setPendingStatus(null);
      setSelectedPaymentMethod('');
      setInstallments(1);
      setDeliverySigner(null);
      setDeliveryInk(false);
    }
  };

  const handleInvoiceCancel = () => {
    setShowInvoiceModal(false);
    setInvoiceNumber('');
    setPendingStatus(null);
    setDeliverySigner(null);
    setDeliveryInk(false);
  };

  const filteredOrders = filterOrders(orders, filter, searchTerm, {
    clientName: (id) => clients.find((c) => c.id === id)?.name ?? '',
    sla: orderSla,
  });
  const filterCounts = countByFilter(orders, orderSla);
  const searching = searchTerm.trim().length > 0;

  // ---- detalhe da OS: abas, ação principal e menu de ações ----
  const primary = selectedOrder && !locked ? nextStep(selectedOrder.status) : null;
  const showBillingTab = !!selectedOrder && can(user, 'billing.send') && (canSendQuote(selectedOrder) || canBill(selectedOrder.status));
  const sigCount = sigs.signatures.length;
  const detailTabs: { id: DetailTab; label: string; hint?: string }[] = [
    { id: 'resumo', label: 'Resumo' },
    { id: 'midia', label: 'Fotos e assinaturas', hint: `${orderPhotos.photos.length} 📷 · ${sigCount}/2 ✍` },
    ...(showBillingTab ? [{ id: 'faturamento' as const, label: 'Faturamento' }] : []),
    { id: 'historico', label: 'Histórico' },
  ];
  const menuItems: ActionItem[] = selectedOrder ? [
    ...(!locked ? [{ key: 'edit', label: 'Editar dados', icon: <Pencil size={16} />, onSelect: handleStartEdit }] : []),
    ...(!locked ? [{ key: 'quote', label: 'Gerar orçamento', icon: <FileText size={16} />, onSelect: () => navigate(`/quotes?orderId=${selectedOrder.id}`) }] : []),
    { key: 'bench', label: 'Abrir na bancada', icon: <ClipboardCheck size={16} />, onSelect: () => navigate(`/bench?os=${selectedOrder.id}`) },
    { key: 'label', label: 'Etiqueta com QR', icon: <Tag size={16} />, onSelect: () => setLabelOpen(true) },
    { key: 'print', label: 'Imprimir termo', icon: <Printer size={16} />, onSelect: () => window.print() },
    ...(can(user, 'delete') && !locked ? [{ key: 'delete', label: 'Excluir OS', icon: <Trash2 size={16} />, danger: true, separated: true, onSelect: () => handleDelete(selectedOrder) }] : []),
  ] : [];

  const handleDelete = async (order: ServiceOrder) => {
    if (await confirmAction({ message: `Excluir a ${order.id} (${order.model})? Esta ação não pode ser desfeita.`, danger: true, confirmLabel: 'Excluir' })) {
      setSelectedOrder(null);
      deleteOrder(order.id);
    }
  };

  // Printable Entry Receipt Component
  const PrintableEntryReceipt = ({ order }: { order: ServiceOrder }) => {
    const client = clients.find(c => c.id === order.clientId);
    if (!order || !client) return null;

    return (
      <div className="hidden print:block fixed inset-0 bg-surface z-[9999] p-8">
        {/* Header */}
        <div className="flex justify-between items-start border-b-2 border-line pb-6 mb-8">
          <div className="flex items-center gap-4">
            <img src="/mci-logo.png" alt="MCI" className="h-16 w-auto object-contain" />
            <div>
              <h1 className="text-2xl font-bold text-ink">ASSISTÊNCIA TÉCNICA</h1>
              <p className="text-sm text-muted">Aputure • Amaran • Cream Source • Astera</p>
            </div>
          </div>
          <div className="text-right">
            <h2 className="text-xl font-bold text-ink">TERMO DE ENTRADA</h2>
            <p className="text-muted font-mono">#{order.id}</p>
            <p className="text-sm text-muted mt-1">{new Date(order.entryDate).toLocaleDateString()}</p>
          </div>
        </div>

        {/* Client and Equipment Info */}
        <div className="grid grid-cols-2 gap-8 mb-8">
          <div>
            <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Dados do Cliente</h3>
            <div className="bg-surface-2 p-4 rounded-lg border border-line">
              <p className="font-bold text-ink text-lg">{client.name}</p>
              <p className="text-ink-2">{client.document}</p>
              <p className="text-ink-2">{client.email}</p>
              <p className="text-ink-2">{client.phone}</p>
              <p className="text-muted text-sm mt-2">{client.address}</p>
            </div>
          </div>
          <div>
            <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Equipamento</h3>
            <div className="bg-surface-2 p-4 rounded-lg border border-line">
              <div className="flex justify-between items-start">
                <div>
                  <p className="font-bold text-ink text-lg">{order.model}</p>
                  <p className="text-ink-2">Série: {order.serialNumber || 'N/A'}</p>
                </div>
                <span className={`px-2 py-1 rounded text-xs font-bold uppercase ${order.serviceType === 'Warranty' ? 'bg-brand-100 text-brand-700' : 'bg-amber-100 text-amber-700'
                  }`}>
                  {order.serviceType === 'Warranty' ? 'Garantia' : 'Orçamento'}
                </span>
              </div>
              <div className="mt-4">
                <p className="text-xs font-bold text-muted uppercase">Estado Físico</p>
                <p className="text-ink-2">{order.condition}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Fault Description */}
        <div className="mb-8">
          <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Defeito Relatado</h3>
          <div className="bg-surface-2 p-4 rounded-lg border border-line">
            <p className="text-ink-2">{order.faultDescription}</p>
          </div>
        </div>

        {/* Accessories Checklist */}
        <div className="mb-8">
          <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Acessórios Recebidos</h3>
          <div className="bg-surface-2 p-4 rounded-lg border border-line">
            {order.accessories.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {order.accessories.map((acc, idx) => (
                  <span key={idx} className="px-3 py-1 bg-surface border border-line rounded text-sm text-ink-2">
                    ✓ {acc}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-muted italic">Nenhum acessório registrado</p>
            )}
          </div>
        </div>

        {/* Tracking QR Code */}
        <div className="flex justify-between items-end mb-8 pt-8 border-t border-line">
          <div className="text-xs text-muted text-justify max-w-[70%]">
            <p className="mb-2"><strong>Condições:</strong> O equipamento será analisado e um orçamento será enviado para aprovação.</p>
            <p className="mb-2">Toda manutenção e peças possuem garantia de 1 ano, exceto por mau uso.</p>
            <p>Acompanhe seu reparo online apontando a câmera para o QR Code ao lado.</p>
          </div>
          <div className="flex flex-col items-center gap-1">
            <QRCodeSVG
              value={`${window.location.origin}/#/tracking/${order.id}?token=${order.trackingToken}`}
              size={80}
              level="M"
            />
            <p className="text-[10px] font-bold text-muted">RASTREIO ONLINE</p>
          </div>
        </div>

        {/* Signature */}
        <div className="grid grid-cols-2 gap-12 mt-16">
          <div className="flex flex-col items-center">
            {sigs.entry
              ? <img src={sigs.entry.image} alt="" className="h-16 w-auto object-contain -mb-2" />
              : <div className="h-16" />}
            <div className="w-full border-b border-line-strong mb-2"></div>
            <p className="text-sm font-medium text-ink-2">Assinatura do Cliente</p>
            <p className="text-xs text-muted">{sigs.entry ? `${sigs.entry.signerName} · ${new Date(sigs.entry.createdAt).toLocaleString('pt-BR')}` : client.name}</p>
          </div>
          <div className="flex flex-col items-center">
            <div className="w-full border-b border-line-strong mb-2"></div>
            <p className="text-sm font-medium text-ink-2">Técnico Responsável</p>
            <p className="text-xs text-muted">MCI Assistência Técnica</p>
          </div>
        </div>

        {sigs.delivery && (
          <div className="mt-10 flex items-end gap-6 border-t border-line pt-4">
            <img src={sigs.delivery.image} alt="" className="h-14 w-auto object-contain" />
            <div className="text-xs text-ink-2">
              <p className="font-bold uppercase text-muted">Recebimento na entrega</p>
              <p>{sigs.delivery.signerName} · {new Date(sigs.delivery.createdAt).toLocaleString('pt-BR')}</p>
              <p className="text-muted">{sigs.delivery.statement}</p>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="fixed bottom-8 left-0 w-full text-center">
          <p className="text-xs text-muted">MCI Assistência Técnica • www.mci.tv • {new Date().toLocaleDateString()}</p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-2xl font-bold text-ink">Ordens de Serviço</h1>
        <button
          onClick={() => setShowNewModal(true)}
          className="bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors shadow-sm w-full sm:w-auto"
        >
          <Plus size={18} />
          Nova Entrada
        </button>
      </div>

      <div className="space-y-3">
        <div className="bg-surface p-4 rounded-xl shadow-sm border border-line">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={18} />
            <input
              type="search"
              placeholder="Buscar OS, cliente ou modelo..."
              aria-label="Buscar OS, cliente, modelo ou série"
              className="w-full pl-10 pr-4 py-2 border border-line rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
        <OrderFilterBar value={filter} counts={filterCounts} onChange={(f) => { setSearchTerm(''); changeFilter(f); }} />
        <p className="text-sm text-muted" aria-live="polite">
          {searching
            ? `${filteredOrders.length} ${filteredOrders.length === 1 ? 'resultado' : 'resultados'} em todas as OS`
            : `${filteredOrders.length} ${filteredOrders.length === 1 ? 'ordem' : 'ordens'}`}
        </p>
      </div>

      {filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-surface p-10 text-center">
          <p className="font-medium text-ink">{searching ? 'Nenhuma OS encontrada para essa busca.' : 'Nenhuma OS nesta situação.'}</p>
          {(searching || filter !== 'todas') && (
            <button type="button" onClick={() => { setSearchTerm(''); changeFilter('todas'); }} className="mt-2 text-sm font-medium text-brand-700 hover:text-brand-800">
              Ver todas as OS
            </button>
          )}
        </div>
      ) : (
        <OrderList orders={filteredOrders} clients={clients} sla={orderSla} onOpen={setSelectedOrder} />
      )}

      {/* NEW ORDER MODAL */}
      {showNewModal && (
        <ModalShell onClose={closeNew}>
          <div className="bg-surface rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-6 border-b sticky top-0 bg-surface z-10 flex justify-between items-center">
              <h2 className="text-xl font-bold">Nova Ordem de Serviço</h2>
              <button onClick={closeNew} className="text-muted hover:text-ink">✕</button>
            </div>
            <div className="p-8">
              <form onSubmit={handleSubmitOrder} className="space-y-8">
                {/* Client Section */}
                <div className="space-y-4">
                  <h2 className="text-lg font-bold border-b pb-2 flex items-center gap-2"><CheckSquare size={20} /> Cliente</h2>
                  <div>
                    <label className="block text-sm font-medium text-ink-2 mb-1">Selecionar Cliente</label>
                    <ClientSearch
                      clients={clients}
                      onSelect={setSelectedClientId}
                      selectedClientId={selectedClientId}
                    />
                  </div>
                </div>



                {/* Service Type Selection */}
                <div className="space-y-4">
                  <h2 className="text-lg font-bold border-b pb-2 flex items-center gap-2"><ClipboardList size={20} /> Tipo de Serviço</h2>
                  <div className="flex flex-col sm:flex-row gap-4">
                    <label className={`flex-1 p-4 border rounded-xl cursor-pointer transition-all ${newOrder.serviceType === 'Paid' ? 'bg-brand-50 border-blue-500 ring-1 ring-blue-500' : 'hover:bg-surface-2'}`}>
                      <input
                        type="radio"
                        name="serviceType"
                        className="hidden"
                        checked={newOrder.serviceType === 'Paid'}
                        onChange={() => setNewOrder({ ...newOrder, serviceType: 'Paid' })}
                      />
                      <div className="font-bold text-ink">Orçamento / Pago</div>
                      <div className="text-sm text-muted">Serviço com custo para o cliente</div>
                    </label>

                    <label className={`flex-1 p-4 border rounded-xl cursor-pointer transition-all ${newOrder.serviceType === 'Warranty' ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500' : 'hover:bg-surface-2'}`}>
                      <input
                        type="radio"
                        name="serviceType"
                        className="hidden"
                        checked={newOrder.serviceType === 'Warranty'}
                        onChange={() => setNewOrder({ ...newOrder, serviceType: 'Warranty' })}
                      />
                      <div className="font-bold text-ink">Garantia</div>
                      <div className="text-sm text-muted">Serviço coberto pela garantia</div>
                    </label>
                  </div>
                </div>

                {/* Equipment Info */}
                <div className="space-y-4">
                  <h2 className="text-lg font-bold border-b pb-2 flex items-center gap-2"><ClipboardList size={20} /> Equipamento</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-ink-2 mb-1">Modelo</label>
                      <input required type="text" placeholder="Ex: LS 600d Pro" className="w-full p-2 border rounded-lg" value={newOrder.model} onChange={e => setNewOrder({ ...newOrder, model: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink-2 mb-1">Nº Série</label>
                      <input required type="text" className="w-full p-2 border rounded-lg font-mono" value={newOrder.serialNumber} onChange={e => setNewOrder({ ...newOrder, serialNumber: e.target.value })} />
                      <WarrantyHint serial={newOrder.serialNumber ?? ''} isWarranty={newOrder.serviceType === 'Warranty'} onUseWarranty={() => setNewOrder({ ...newOrder, serviceType: 'Warranty' })} />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-ink-2 mb-1">Estado Físico / Condições</label>
                    <input required type="text" placeholder="Riscos, amassados, sujeira..." className="w-full p-2 border rounded-lg" value={newOrder.condition} onChange={e => setNewOrder({ ...newOrder, condition: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-ink-2 mb-1">Defeito Reclamado</label>
                    <textarea required rows={3} className="w-full p-2 border rounded-lg" value={newOrder.faultDescription} onChange={e => setNewOrder({ ...newOrder, faultDescription: e.target.value })} />
                  </div>
                </div>

                {/* Checklist */}
                <div className="space-y-4">
                  <h2 className="text-lg font-bold border-b pb-2">Checklist de Acessórios</h2>
                  <div className="flex flex-wrap gap-3">
                    {commonAccessories.map(acc => (
                      <button
                        key={acc}
                        type="button"
                        onClick={() => handleAddAccessory(acc)}
                        className={`px-3 py-1 rounded-full text-sm border transition-colors ${(newOrder.accessories || []).includes(acc)
                          ? 'bg-brand-600 text-white border-brand-600'
                          : 'bg-surface text-ink-2 border-line hover:border-brand-400'
                          }`}
                      >
                        {acc}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Outro acessório..."
                      className="flex-1 p-2 border rounded-lg text-sm"
                      value={accessoryInput}
                      onChange={e => setAccessoryInput(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (accessoryInput) {
                          handleAddAccessory(accessoryInput);
                          setAccessoryInput('');
                        }
                      }}
                      className="bg-line px-3 rounded-lg text-sm font-medium hover:bg-line-strong"
                    >
                      Adicionar
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  <h2 className="text-lg font-bold border-b pb-2 flex items-center gap-2"><Camera size={20} /> Fotos da entrada</h2>
                  <PendingPhotosField value={entryPhotos} onChange={setEntryPhotos} />
                </div>

                <div className="flex justify-end pt-4">
                  <button type="submit" className="bg-brand-600 text-white px-8 py-3 rounded-lg font-bold text-lg hover:bg-brand-700 shadow-lg shadow-brand-500/30 transition-all">
                    Gerar Ordem de Serviço
                  </button>
                </div>
              </form>
            </div>
          </div >
        </ModalShell>
      )}

      {/* VIEW/EDIT MODAL */}
      {
        selectedOrder && (
          <ModalShell label={`Ordem de serviço ${selectedOrder.id}`} onClose={() => { setSelectedOrder(null); setIsEditing(false); }}>
            <div className="bg-surface rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
              <div className="shrink-0 p-6 border-b bg-surface-2 flex justify-between items-center">
                <div>
                  <h2 className="text-xl font-bold text-ink">Ordem de Serviço #{selectedOrder.id}</h2>
                  <p className="text-sm text-muted">{new Date(selectedOrder.entryDate).toLocaleString()}</p>
                </div>
                <button onClick={() => {
                  setSelectedOrder(null);
                  setIsEditing(false);
                  setEditOrder(null);
                }} className="text-muted hover:text-ink-2">✕</button>
              </div>

              <div className="p-4 sm:p-6 space-y-6 min-h-0 flex-1 overflow-y-auto">
                {locked && <LockedOrderBanner order={selectedOrder} />}
                <BillingReturnBanner orderId={selectedOrder.id} link />
                <OrderStatusCard status={selectedOrder.status} sla={orderSla[selectedOrder.id]} locked={locked} onChange={handleStatusChange} />

                <div role="tablist" aria-label="Seções da OS" className="-mb-2 flex gap-1 overflow-x-auto border-b border-line">
                  {detailTabs.map((tab) => (
                    <button
                      key={tab.id} role="tab" id={`os-tab-${tab.id}`} aria-selected={detailTab === tab.id} aria-controls={`os-panel-${tab.id}`}
                      onClick={() => setDetailTab(tab.id)}
                      className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${detailTab === tab.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted hover:text-ink'}`}
                    >
                      {tab.label}
                      {tab.hint && <span className="ml-1.5 rounded-full bg-surface-2 px-1.5 text-xs font-medium text-muted">{tab.hint}</span>}
                    </button>
                  ))}
                </div>

                {detailTab === 'resumo' && (
                <div role="tabpanel" id="os-panel-resumo" aria-labelledby="os-tab-resumo" className="space-y-6">
                <div className="grid grid-cols-2 gap-6">
                  <div>
                    <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Equipamento</h3>
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          className="w-full p-2 border rounded-lg text-sm"
                          value={editOrder?.model}
                          onChange={e => setEditOrder({ ...editOrder!, model: e.target.value })}
                          placeholder="Modelo"
                        />
                        <input
                          type="text"
                          className="w-full p-2 border rounded-lg text-sm font-mono"
                          value={editOrder?.serialNumber}
                          onChange={e => setEditOrder({ ...editOrder!, serialNumber: e.target.value })}
                          placeholder="Nº Série"
                        />
                      </div>
                    ) : (
                      <>
                        <p className="font-medium text-lg text-ink">{selectedOrder.model}</p>
                        <p className="font-mono text-sm text-muted">{selectedOrder.serialNumber}</p>
                        <WarrantyHint serial={selectedOrder.serialNumber} />
                      </>
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Cliente</h3>
                    {isEditing ? (
                      <div className="text-sm text-ink-2 bg-surface-2 p-2 rounded">
                        {clients.find(c => c.id === editOrder?.clientId)?.name || 'Cliente Removido'}
                        <p className="text-xs text-muted mt-1">(Troca de cliente via edição não permitida)</p>
                      </div>
                    ) : (
                      <p className="font-medium text-lg text-ink">
                        {clients.find(c => c.id === selectedOrder.clientId)?.name || 'Cliente Removido'}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-6">
                  <div>
                    <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Tipo de Serviço</h3>
                    {isEditing ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditOrder({ ...editOrder!, serviceType: 'Paid' })}
                          className={`flex-1 py-1 rounded border text-xs font-bold transition-colors ${editOrder?.serviceType === 'Paid' ? 'bg-brand-600 text-white border-brand-600' : 'bg-surface text-ink-2 border-line'}`}
                        >
                          Orçamento
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditOrder({ ...editOrder!, serviceType: 'Warranty' })}
                          className={`flex-1 py-1 rounded border text-xs font-bold transition-colors ${editOrder?.serviceType === 'Warranty' ? 'bg-amber-600 text-white border-amber-600' : 'bg-surface text-ink-2 border-line'}`}
                        >
                          Garantia
                        </button>
                      </div>
                    ) : (
                      <span className={`px-2 py-1 rounded text-xs font-bold uppercase ${selectedOrder.serviceType === 'Warranty' ? 'bg-brand-100 text-brand-700' : 'bg-amber-100 text-amber-700'}`}>
                        {selectedOrder.serviceType === 'Warranty' ? 'Garantia' : 'Orçamento'}
                      </span>
                    )}
                  </div>
                  <div>
                    {/* Placeholder for future info or empty */}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Defeito Reclamado</h3>
                  {isEditing ? (
                    <textarea
                      rows={3}
                      className="w-full p-2 border rounded-lg text-sm"
                      value={editOrder?.faultDescription}
                      onChange={e => setEditOrder({ ...editOrder!, faultDescription: e.target.value })}
                    />
                  ) : (
                    <div className="bg-surface-2 p-3 rounded-lg text-ink-2 border border-line">
                      {selectedOrder.faultDescription}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Estado Físico / Condições</h3>
                  {isEditing ? (
                    <input
                      type="text"
                      className="w-full p-2 border rounded-lg text-sm"
                      value={editOrder?.condition}
                      onChange={e => setEditOrder({ ...editOrder!, condition: e.target.value })}
                    />
                  ) : (
                    <div className="bg-surface-2 p-3 rounded-lg text-ink-2 border border-line">
                      {selectedOrder.condition || 'Não informado'}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Acessórios Checkados</h3>
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {commonAccessories.map(acc => (
                          <button
                            key={acc}
                            type="button"
                            onClick={() => handleEditAccessory(acc)}
                            className={`px-2 py-1 rounded-full text-xs border transition-colors ${(editOrder?.accessories || []).includes(acc)
                              ? 'bg-brand-600 text-white border-brand-600'
                              : 'bg-surface text-ink-2 border-line'
                              }`}
                          >
                            {acc}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Outro acessório..."
                          className="flex-1 p-2 border rounded-lg text-xs"
                          id="edit-accessory-input"
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              const input = e.currentTarget;
                              if (input.value) {
                                handleEditAccessory(input.value);
                                input.value = '';
                                e.preventDefault();
                              }
                            }
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedOrder.accessories.map(acc => (
                        <span key={acc} className="px-2 py-1 bg-surface-2 text-ink-2 text-sm rounded-md border border-line">
                          {acc}
                        </span>
                      ))}
                      {selectedOrder.accessories.length === 0 && <span className="text-muted italic">Nenhum acessório registrado</span>}
                    </div>
                  )}
                </div>

                </div>
                )}

                {detailTab === 'midia' && (
                <div role="tabpanel" id="os-panel-midia" aria-labelledby="os-tab-midia" className="space-y-6">
                {/* Fotos da entrada e da saída */}
                <div className="grid gap-4 lg:grid-cols-2">
                  <OrderPhotoPanel orderId={selectedOrder.id} kind="entry" photos={orderPhotos.photos} canEdit={canPhoto && !locked} onChanged={orderPhotos.reload} />
                  <OrderPhotoPanel orderId={selectedOrder.id} kind="exit" photos={orderPhotos.photos} canEdit={canPhoto && !locked} onChanged={orderPhotos.reload} />
                </div>

                {/* Assinaturas do cliente (entrada e entrega) */}
                {isStaffRole(user?.role) && (
                  <SignaturesPanel
                    orderId={selectedOrder.id} clientName={clients.find((c) => c.id === selectedOrder.clientId)?.name}
                    signatures={sigs.signatures} onChanged={async () => { await sigs.reload(); setHistoryKey((k) => k + 1); }}
                    locked={locked} canCollect={canSign} canRemove={can(user, 'signature.remove')}
                  />
                )}

                </div>
                )}

                {detailTab === 'faturamento' && showBillingTab && (
                  <div role="tabpanel" id="os-panel-faturamento" aria-labelledby="os-tab-faturamento">
                    <BillingPanel order={selectedOrder} client={clients.find((c) => c.id === selectedOrder.clientId)} />
                  </div>
                )}

                {detailTab === 'historico' && (
                  <div role="tabpanel" id="os-panel-historico" aria-labelledby="os-tab-historico">
                    <OrderTimeline orderId={selectedOrder.id} refreshKey={historyKey} allowNote={!locked} />
                  </div>
                )}
              </div>

              <div className="shrink-0 p-4 border-t bg-surface-2 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
                {isEditing ? (
                  <>
                    <button
                      onClick={handleCancelEdit}
                      className="px-6 py-2 bg-line text-ink-2 rounded-lg hover:bg-line-strong font-medium"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={handleSaveEdit}
                      className="px-6 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 font-medium"
                    >
                      Salvar Alterações
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setSelectedOrder(null)}
                      className="hidden sm:inline-flex items-center px-5 py-2 h-10 bg-line text-ink-2 rounded-lg hover:bg-line-strong font-medium text-sm"
                    >
                      Fechar
                    </button>
                    {!locked && <button
                      onClick={() => setNotifyOpen(true)}
                      className="px-4 h-10 bg-brand-100 text-brand-700 rounded-lg hover:bg-brand-200 font-semibold text-sm flex items-center justify-center gap-2 w-full sm:w-auto"
                    >
                      <MessageCircle size={16} aria-hidden />
                      Avisar cliente
                    </button>}
                    <ActionMenu items={menuItems} />
                    {primary && (
                      <button
                        onClick={() => handleStatusChange(primary.to)}
                        className="col-span-2 order-first sm:order-none sm:col-auto px-5 h-10 bg-brand-600 text-white rounded-lg hover:bg-brand-700 font-semibold text-sm shadow-sm"
                      >
                        {primary.label}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Printable Entry Receipt */}
            <PrintableEntryReceipt order={selectedOrder} />
          </ModalShell>
        )
      }

      {/* INVOICE NUMBER MODAL */}
      {showInvoiceModal && (
        <ModalShell onClose={() => setShowInvoiceModal(false)}>
          <div className="bg-surface rounded-2xl w-full max-w-md shadow-2xl">
            <div className="p-6 border-b bg-brand-50 flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold text-ink">Número da Nota Fiscal</h2>
                <p className="text-sm text-muted">Ordem #{selectedOrder?.id}</p>
              </div>
              <button onClick={handleInvoiceCancel} className="text-muted hover:text-ink-2">✕</button>
            </div>

            <div className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="block text-sm font-bold text-ink-2 mb-2">
                  Número da Nota Fiscal
                </label>
                <input
                  type="text"
                  placeholder="Ex: NF-12345"
                  className="w-full p-3 border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      // Don't submit here if we need to pick payment
                    }
                  }}
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-ink-2 mb-3">Forma de Pagamento</label>
                <div className="grid grid-cols-2 gap-2">
                    {[
                        { id: 'Pix', icon: QrCode, color: 'text-teal-600', bg: 'bg-teal-50' },
                        { id: 'Cartão de Crédito', icon: CreditCard, color: 'text-brand-700', bg: 'bg-brand-50' },
                        { id: 'Cartão de Débito', icon: CreditCard, color: 'text-indigo-600', bg: 'bg-indigo-50' },
                        { id: 'Dinheiro', icon: Banknote, color: 'text-brand-700', bg: 'bg-brand-50' },
                        { id: 'Transferência', icon: Send, color: 'text-orange-600', bg: 'bg-orange-50' },
                        { id: 'Boleto', icon: FileText, color: 'text-ink-2', bg: 'bg-surface-2' },
                    ].map((method) => (
                        <button
                            key={method.id}
                            type="button"
                            onClick={() => setSelectedPaymentMethod(method.id)}
                            className={`flex items-center gap-3 p-3 rounded-xl border-2 transition-all ${
                                selectedPaymentMethod === method.id 
                                ? `border-brand-500 ${method.bg} shadow-sm` 
                                : 'border-line hover:border-line bg-surface'
                            }`}
                        >
                            <method.icon className={method.color} size={20} />
                            <span className="text-xs font-bold uppercase">{method.id}</span>
                        </button>
                    ))}
                </div>

                {selectedPaymentMethod === 'Cartão de Crédito' && (
                    <div className="mt-4 p-4 bg-brand-50 rounded-xl border border-brand-100 animate-in fade-in slide-in-from-top-2">
                        <label className="block text-sm font-bold text-brand-900 mb-2">Parcelamento</label>
                        <select 
                            value={installments} 
                            onChange={(e) => setInstallments(parseInt(e.target.value))}
                            className="w-full p-2 border border-brand-200 rounded-lg focus:ring-2 focus:ring-blue-500/20"
                        >
                            {[...Array(12)].map((_, i) => {
                                const total = selectedOrder ? orderBreakdown(selectedOrder).total : 0;
                                return <option key={i+1} value={i+1}>{i+1}x {i === 0 ? '(À vista)' : `de ${brl((total / (i+1)))}`}</option>
                            })}
                        </select>
                    </div>
                )}
              </div>

              {selectedOrder && canSign && (
                <div>
                  <label className="block text-sm font-bold text-ink-2 mb-1">Assinatura de recebimento</label>
                  {sigs.delivery ? (
                    <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">Já assinada por {sigs.delivery.signerName}.</p>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-muted">Declaro que recebi o equipamento, com os acessórios registrados, após o serviço realizado.</p>
                      <input
                        type="text" aria-label="Nome de quem recebe" maxLength={120}
                        className="w-full p-2 border border-line-strong rounded-lg text-sm"
                        value={deliverySigner ?? clients.find((c) => c.id === selectedOrder.clientId)?.name ?? ''}
                        onChange={(e) => setDeliverySigner(e.target.value)}
                      />
                      <SignaturePad ref={deliveryPad} onChange={setDeliveryInk} />
                      {!deliveryInk && <p className="text-xs text-amber-700">Sem assinatura: o sistema pergunta antes de entregar.</p>}
                    </div>
                  )}
                </div>
              )}

              {selectedOrder && (
                <div>
                  <label className="block text-sm font-bold text-ink-2 mb-1">Fotos da saída</label>
                  <OrderPhotoPanel
                    bare orderId={selectedOrder.id} kind="exit" photos={orderPhotos.photos} canEdit={canPhoto} onChanged={orderPhotos.reload}
                    hint="Fotografe o produto e os acessórios que o cliente está levando."
                  />
                </div>
              )}
            </div>

            <div className="p-4 border-t bg-surface-2 flex justify-end gap-2">
              <button
                onClick={handleInvoiceCancel}
                className="px-6 py-2 bg-line text-ink-2 rounded-lg hover:bg-line-strong font-medium transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleInvoiceSubmit}
                className="px-6 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 font-medium transition-colors shadow-sm"
              >
                Confirmar
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {selectedOrder && (
        <LabelDialog open={labelOpen} onClose={() => setLabelOpen(false)} order={selectedOrder} client={clients.find((c) => c.id === selectedOrder.clientId)} />
      )}

      {signAfterCreate && (
        <SignatureModal
          open onClose={() => setSignAfterCreate(null)} orderId={signAfterCreate.orderId} kind="entry" defaultName={signAfterCreate.clientName}
          onSigned={() => { void sigs.reload(); }}
        />
      )}

      {selectedOrder && (
        <NotifyClient
          open={notifyOpen} onClose={() => setNotifyOpen(false)} order={selectedOrder}
          client={clients.find((c) => c.id === selectedOrder.clientId)} settings={settings}
          onSent={() => setHistoryKey((k) => k + 1)}
        />
      )}
    </div >
  );
};

export default ServiceOrders;