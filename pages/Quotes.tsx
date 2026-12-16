import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { OrderStatus, ServiceOrderItem } from '../types';
import { useIsDesktop } from '../lib/useMediaQuery';
import { FileText, Trash2, Printer, Send, CreditCard, Banknote, QrCode, Check, Save, Sparkles, Search, X } from 'lucide-react';
import { orderBreakdown, sumItems, brl } from '../lib/money';
import { uploadPaymentProof, openPaymentProof, removePaymentProof, isLegacyBlobProof } from '../lib/storage';
import { toast, Badge, Button, IconButton, Card, CardHeader, CardBody, Field, Input, Select, Textarea, StatusBadge, PageHeader, EmptyState } from '../components/ui';
import { NotifyClient } from '../components/workshop/NotifyClient';
import { QuoteBillingButton } from '../components/billing/QuoteBillingButton';
import { canSendQuote } from '../lib/billing';
import { can } from '../lib/permissions';
import { technicianFor } from '../lib/quotePdf';
import { isOrderLocked } from '../lib/orderLock';
import { LockedOrderBanner } from '../components/workshop/LockedOrderBanner';
import { BillingReturnBadge, BillingReturnBanner } from '../components/billing/BillingReturnBanner';
import { availabilityOf, pendingParts, pendingQty, reservedByPart } from '../lib/stock';

const Quotes = () => {
  const { orders, parts, updateOrder, clients, user, purchaseOrders, settings } = useApp();
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [selectedOrderId, setSelectedOrderId] = useState(searchParams.get('orderId') || '');
  const [partSearch, setPartSearch] = useState('');
  const [showPartDropdown, setShowPartDropdown] = useState(false);
  const [laborDescription, setLaborDescription] = useState(''); // Local state for optimization
  const [technicalReport, setTechnicalReport] = useState(''); // Local state for optimization
  const [laborCostLocal, setLaborCostLocal] = useState('0');
  const [shippingCostLocal, setShippingCostLocal] = useState('0');
  const [discountLocal, setDiscountLocal] = useState('0');
  const [localItems, setLocalItems] = useState<ServiceOrderItem[]>([]);
  const [installments, setInstallments] = useState(1);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const reservedAll = useMemo(() => reservedByPart(orders, purchaseOrders), [orders, purchaseOrders]);

  useEffect(() => {
    const id = searchParams.get('orderId');
    if (id) setSelectedOrderId(id);
  }, [searchParams]);

  // Find orders that need a quote (Diagnosing or Waiting Approval)
  const pendingOrders = orders.filter(o =>
    [OrderStatus.DIAGNOSING, OrderStatus.WAITING_APPROVAL].includes(o.status)
  );

  // Em tela larga abre direto a primeira OS pendente (em vez de um painel vazio); no celular a lista vem primeiro.
  const isDesktop = useIsDesktop();
  const firstPendingId = pendingOrders[0]?.id;
  useEffect(() => {
    if (isDesktop && !selectedOrderId && firstPendingId) setSelectedOrderId(firstPendingId);
  }, [isDesktop, selectedOrderId, firstPendingId]);

  const selectedOrder = orders.find(o => o.id === selectedOrderId);
  // OS entregue é somente leitura (só o faturamento segue disponível).
  const locked = isOrderLocked(selectedOrder);
  const selectedClient = selectedOrder ? clients.find(c => c.id === selectedOrder.clientId) : null;

  // Técnico responsável (rodapé do orçamento) conforme o usuário logado
  const technicianData = technicianFor(user?.email);

  const handleAddItem = (partId: string) => {
    if (!selectedOrder) return;
    const part = parts.find(p => p.id === partId);
    if (!part) return;

    // Use localItems as the source of truth to avoid stale data from selectedOrder.items
    const currentItems = [...localItems];
    
    // Group all items by partId to ensure no duplicates exist
    const itemMap = new Map<string, ServiceOrderItem>();
    
    // Add existing items to map
    currentItems.forEach(item => {
      const existing = itemMap.get(item.partId);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        itemMap.set(item.partId, { ...item });
      }
    });

    // Add/Increment the new part
    const existingInMap = itemMap.get(partId);
    if (existingInMap) {
      existingInMap.quantity += 1;
    } else {
      itemMap.set(partId, {
        partId: part.id,
        quantity: 1,
        unitPrice: part.price
      });
    }

    const groupedItems = Array.from(itemMap.values());

    const updatedOrder = {
      ...selectedOrder,
      items: groupedItems
    };
    
    // Update local state immediately for UI responsiveness
    setLocalItems(groupedItems);
    // Update DB
    updateOrder(updatedOrder);
    setPartSearch('');
    setShowPartDropdown(false);
  };

  // Filter parts based on search (name or code)
  const filteredParts = parts.filter(part => {
    const search = partSearch.toLowerCase();
    const name = part.name?.toLowerCase() || '';
    const code = part.code?.toLowerCase() || '';
    const fab = part.skuManufacturer?.toLowerCase() || '';
    return name.includes(search) || code.includes(search) || fab.includes(search);
  });

  const handleRemoveItem = (index: number) => {
    if (!selectedOrder) return;
    const newItems = [...localItems];
    newItems.splice(index, 1);
    setLocalItems(newItems);
    updateOrder({ ...selectedOrder, items: newItems });
  };

  const handleItemPriceChange = (index: number, newPrice: string) => {
    if (!selectedOrder) return;
    const newItems = [...localItems];
    // Create a new object to avoid mutating the original
    // Use the raw string for the input if possible, but here we still store as number
    // To fix trailing dot/zero issues, we'd need to store strings in localItems.
    // However, simply using localItems for the map fixes the main "stuck" issue.
    const numericPrice = parseFloat(newPrice.replace(',', '.'));
    newItems[index] = { ...newItems[index], unitPrice: isNaN(numericPrice) ? 0 : numericPrice };
    setLocalItems(newItems);
  };

  const handleItemPriceBlur = (index: number) => {
    if (!selectedOrder) return;
    // Sync with DB on blur
    updateOrder({ ...selectedOrder, items: localItems });
  };

  const handleItemQtyChange = (index: number, newQty: number) => {
    if (!selectedOrder) return;
    const newItems = [...localItems];
    newItems[index] = { ...newItems[index], quantity: newQty };
    setLocalItems(newItems);
    updateOrder({ ...selectedOrder, items: newItems });
  };

  const handleLaborChange = (val: number) => {
    if (selectedOrder) {
      updateOrder({ ...selectedOrder, laborCost: val });
    }
  };

  // Sync local state when selectedOrder changes
  useEffect(() => {
    if (selectedOrder) {
      setLaborDescription(selectedOrder.laborDescription || '');
      setTechnicalReport(selectedOrder.technicalReport || '');
      setLaborCostLocal(String(selectedOrder.laborCost || 0));
      setShippingCostLocal(String(selectedOrder.shippingCost || 0));
      setDiscountLocal(String(selectedOrder.discount || 0));
      setLocalItems(selectedOrder.items || []);
    }
  }, [selectedOrder?.id]); // Only reset when ID changes, preventing loops if we depended on full object

  const handleLaborDescriptionChange = (description: string) => {
    setLaborDescription(description);
  };

  const handleLaborDescriptionBlur = () => {
    if (selectedOrder && selectedOrder.laborDescription !== laborDescription) {
      updateOrder({ ...selectedOrder, laborDescription });
    }
  };

  const handleTechnicalReportChange = (report: string) => {
    setTechnicalReport(report);
  };

  const handleTechnicalReportBlur = () => {
    if (selectedOrder && selectedOrder.technicalReport !== technicalReport) {
      updateOrder({ ...selectedOrder, technicalReport });
    }
  };

  const handleShippingChangeLocal = (method: string) => {
    if (selectedOrder) {
      updateOrder({ ...selectedOrder, shippingMethod: method });
    }
  };

  const handleLaborBlur = () => {
    const val = parseFloat(laborCostLocal) || 0;
    if (selectedOrder && selectedOrder.laborCost !== val) {
      updateOrder({ ...selectedOrder, laborCost: val });
    }
  };

  const handleShippingBlur = () => {
    const val = parseFloat(shippingCostLocal) || 0;
    if (selectedOrder && selectedOrder.shippingCost !== val) {
      updateOrder({ ...selectedOrder, shippingCost: val });
    }
  };

  const handleDiscountBlur = () => {
    const val = parseFloat(discountLocal) || 0;
    if (selectedOrder && selectedOrder.discount !== val) {
      updateOrder({ ...selectedOrder, discount: val });
    }
  };

  const handlePaymentMethodChange = (method: string) => {
    if (selectedOrder) {
      const finalMethod = method === 'Cartão de Crédito' ? `${method} (${installments}x)` : method;
      updateOrder({ ...selectedOrder, paymentMethod: finalMethod });
    }
  };

  useEffect(() => {
    if (selectedOrder?.paymentMethod?.includes('Cartão de Crédito')) {
        const match = selectedOrder.paymentMethod.match(/\((\d+)x\)/);
        if (match) setInstallments(parseInt(match[1]));
    }
  }, [selectedOrder?.id]);

  const handlePaymentProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!selectedOrder || !file) return;

    setUploadingProof(true);
    try {
      // O arquivo vai para o bucket privado; na OS fica só o caminho dele.
      const path = await uploadPaymentProof(selectedOrder.id, file);
      const previous = selectedOrder.paymentProofUrl;
      const saved = await updateOrder({ ...selectedOrder, paymentProofUrl: path });
      if (saved && previous && !isLegacyBlobProof(previous)) {
        removePaymentProof(previous).catch(() => { /* arquivo antigo órfão não bloqueia */ });
      }
    } catch (err: any) {
      console.error('Error uploading payment proof:', err);
      toast.error('Erro ao enviar o comprovante: ' + (err.message || String(err)));
    } finally {
      setUploadingProof(false);
      input.value = '';
    }
  };

  const handleViewPaymentProof = async () => {
    if (!selectedOrder?.paymentProofUrl) return;
    try {
      await openPaymentProof(selectedOrder.paymentProofUrl);
    } catch (err: any) {
      toast.error('Erro ao abrir o comprovante: ' + (err.message || String(err)));
    }
  };

  // Valores do orçamento em edição (itens locais + dados da OS), pela regra única de lib/money.
  const breakdown = selectedOrder ? orderBreakdown({ ...selectedOrder, items: localItems }) : null;
  const calculateTotal = () => breakdown?.total ?? 0;
  const calculateDiscountAmount = () => breakdown?.discountAmount ?? 0;

  /**
   * "Enviar p/ aprovação": salva o orçamento, muda a OS para "Aguardando Aprovação" e abre a
   * mensagem pronta (WhatsApp / e-mail) com o link. O cliente confere o orçamento nesse link e
   * clica em autorizar; só então a OS entra na fila de manutenção.
   */
  const handleSendForApproval = async () => {
    if (!selectedOrder) return;
    if (localItems.length === 0 && !(parseFloat(laborCostLocal) > 0)) {
      toast.error('Adicione peças ou mão de obra ao orçamento antes de enviar ao cliente.');
      return;
    }
    try {
      const saved = await updateOrder({
        ...selectedOrder,
        items: localItems,
        laborDescription,
        technicalReport,
        laborCost: parseFloat(laborCostLocal) || 0,
        shippingCost: parseFloat(shippingCostLocal) || 0,
        discount: parseFloat(discountLocal) || 0,
        status: OrderStatus.WAITING_APPROVAL,
      });
      if (!saved) return;
      toast.success('Orçamento salvo. Envie o link ao cliente para ele autorizar.');
      setNotifyOpen(true);
    } catch (err) {
      console.error('Error sending quote:', err);
      toast.error('Não foi possível enviar o orçamento para aprovação.');
    }
  };

  const handleSaveQuote = async () => {
    if (!selectedOrder) return;
    
    const updatedOrder = {
      ...selectedOrder,
      items: localItems,
      laborDescription,
      technicalReport,
      laborCost: parseFloat(laborCostLocal) || 0,
      shippingCost: parseFloat(shippingCostLocal) || 0,
      discount: parseFloat(discountLocal) || 0,
    };

    try {
      const saved = await updateOrder(updatedOrder);
      if (saved) toast.success('Orçamento salvo com sucesso!');
    } catch (err) {
      console.error('Error saving quote:', err);
      toast.error('Erro ao salvar orçamento.');
    }
  };

  /** Antes de conferir o envio ao faturamento, grava o que está na tela (sem mudar o status da OS). */
  const saveForBilling = async (): Promise<boolean> => {
    if (!selectedOrder) return false;
    try {
      const saved = await updateOrder({
        ...selectedOrder,
        items: localItems,
        laborDescription,
        technicalReport,
        laborCost: parseFloat(laborCostLocal) || 0,
        shippingCost: parseFloat(shippingCostLocal) || 0,
        discount: parseFloat(discountLocal) || 0,
      });
      return !!saved;
    } catch (err) {
      console.error('Error saving quote before billing:', err);
      toast.error('Não consegui salvar o orçamento antes de enviar ao faturamento.');
      return false;
    }
  };

  const handleCleanupDuplicates = async () => {
    if (!selectedOrder) return;
    
    const itemMap = new Map<string, ServiceOrderItem>();
    
    // Merge duplicates and reset quantity to 1 as requested
    localItems.forEach(item => {
      if (!itemMap.has(item.partId)) {
        itemMap.set(item.partId, { ...item, quantity: 1 });
      }
    });

    const cleanedItems = Array.from(itemMap.values());
    const updatedOrder = { ...selectedOrder, items: cleanedItems };

    try {
      const saved = await updateOrder(updatedOrder);
      if (!saved) return;
      setLocalItems(cleanedItems);
      toast.success('Itens duplicados removidos com sucesso! Quantidade resetada para 1 unidade.');
    } catch (err) {
      console.error('Error cleaning duplicates:', err);
      toast.error('Erro ao limpar duplicados.');
    }
  };

  // Printable Component
  const PrintableQuote = ({ order, client, parts, total }: any) => {
    if (!order) return null;

    return (
      <div className="hidden print:flex flex-col fixed inset-0 bg-surface z-[9999]">
        {/* Main Content Wrapper */}
        <div className="flex-1 p-8">
          {/* Header */}
          <div className="flex justify-between items-start border-b border-line pb-6 mb-8">
            <div className="flex items-center gap-4">
              <img src="/mci-logo.png" alt="MCI" className="h-16 w-auto object-contain" />
              <div>
                <h1 className="text-2xl font-bold text-ink">ASSISTÊNCIA TÉCNICA</h1>
                <p className="text-sm text-muted">Aputure • Amaran • Cream Source • Astera</p>
              </div>
            </div>
            <div className="text-right">
              <h2 className="text-xl font-bold text-ink">ORÇAMENTO</h2>
              <p className="text-muted font-mono">#{order.id}</p>
              <p className="text-sm text-muted mt-1">{new Date().toLocaleDateString()}</p>
            </div>
          </div>

          {/* Info Grid - Row 1 (MCI and Client) */}
          <div className="grid grid-cols-2 gap-8 mb-8">
            <div>
              <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Prestador de Serviço</h3>
              <div className="bg-surface-2 p-4 rounded-lg border border-line h-full">
                <p className="font-bold text-ink text-lg">Multi Comercial Importadora</p>
                <p className="text-ink-2">CNPJ: 05.502.390/0003-83</p>
                <p className="text-ink-2">Av. Imperatriz Leopoldina, 1718 - Vila Leopoldina</p>
                <p className="text-ink-2">São Paulo-SP, 05305-003</p>
                <p className="text-ink-2">2° andar</p>
              </div>
            </div>
            <div>
              <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Dados do Cliente</h3>
              <div className="bg-surface-2 p-4 rounded-lg border border-line h-full">
                <p className="font-bold text-ink text-lg">{client?.name || 'Cliente Não Identificado'}</p>
                <p className="text-ink-2">{client?.document}</p>
                <p className="text-ink-2">{client?.email}</p>
                <p className="text-ink-2">{client?.phone}</p>
                <p className="text-muted text-sm mt-2">{client?.address}</p>
              </div>
            </div>
          </div>

          {/* Info Grid - Row 2 (Equipment) */}
          <div className="mb-8">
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
                <p className="text-xs font-bold text-muted uppercase">Defeito Relatado</p>
                <p className="text-ink-2">{order.faultDescription}</p>
              </div>
              {order.accessories && order.accessories.length > 0 && (
                <div className="mt-4 border-t border-line pt-2">
                  <p className="text-xs font-bold text-muted uppercase">Acessórios</p>
                  <p className="text-ink-2 text-sm">{Array.isArray(order.accessories) ? order.accessories.join(', ') : order.accessories}</p>
                </div>
              )}
            </div>
          </div>

          {/* Technical Report */}
          {order.technicalReport && (
            <div className="mb-8">
              <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Relatório Técnico</h3>
              <div className="bg-surface-2 p-4 rounded-lg border border-line text-ink-2 whitespace-pre-wrap">
                {order.technicalReport}
              </div>
            </div>
          )}

          {/* Items Table */}
          <div className="mb-8">
            <h3 className="text-sm font-bold text-muted uppercase tracking-wider mb-2">Peças e Serviços</h3>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b-2 border-line">
                  <th className="text-left py-3 text-ink-2 font-bold">Código</th>
                  <th className="text-left py-3 text-ink-2 font-bold">Descrição</th>
                  <th className="text-right py-3 text-ink-2 font-bold">Qtd</th>
                  <th className="text-right py-3 text-ink-2 font-bold">Unitário</th>
                  <th className="text-right py-3 text-ink-2 font-bold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {order.items?.map((item: any, idx: number) => {
                  const part = parts.find((p: any) => p.id === item.partId);
                  return (
                    <tr key={idx}>
                      <td className="py-3 text-ink-2 font-mono text-xs">{part?.code || '-'}</td>
                      <td className="py-3 text-ink">
                        <span className="font-medium">{part?.name || 'Item Diverso'}</span>
                        {!part && <span className="text-xs text-muted ml-2">({item.partId})</span>}
                      </td>
                      <td className="py-3 text-right text-ink-2">{item.quantity}</td>
                      <td className="py-3 text-right text-ink-2 whitespace-nowrap">{brl(item.unitPrice)}</td>
                      <td className="py-3 text-right text-ink font-medium whitespace-nowrap">{brl((item.unitPrice * item.quantity))}</td>
                    </tr>
                  );
                })}
                {/* Labor Description Detail */}
                {order.laborCost > 0 && order.laborDescription && (
                  <tr className="bg-surface-2/50">
                    <td colSpan={5} className="py-2 text-sm text-muted italic pl-4 border-l-2 border-line">
                      {order.laborDescription}
                    </td>
                  </tr>
                )}
                {/* Labor Row */}
                {order.laborCost > 0 && (
                  <tr className="bg-surface-2/50">
                    <td colSpan={2} className="py-3 text-ink font-medium">Mão de Obra Especializada</td>
                    <td className="py-3 text-right text-ink-2">1</td>
                    <td className="py-3 text-right text-ink-2 whitespace-nowrap">{brl(order.laborCost)}</td>
                    <td className="py-3 text-right text-ink font-medium whitespace-nowrap">{brl(order.laborCost)}</td>
                  </tr>
                )}
                {/* Shipping Row */}
                {(order.shippingCost > 0 || order.shippingMethod) && (
                  <tr className="bg-surface-2/50">
                    <td colSpan={2} className="py-3 text-ink font-medium">Frete: {order.shippingMethod || 'Envio'}</td>
                    <td className="py-3 text-right text-ink-2">1</td>
                    <td className="py-3 text-right text-ink-2 whitespace-nowrap">{brl((order.shippingCost || 0))}</td>
                    <td className="py-3 text-right text-ink font-medium whitespace-nowrap">{brl((order.shippingCost || 0))}</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-line">
                  <td colSpan={4} className="pt-4 text-right text-ink-2">Subtotal Peças</td>
                  <td className="pt-4 text-right text-ink whitespace-nowrap">{brl(sumItems(order.items))}</td>
                </tr>
                {order.discount > 0 && (
                  <tr>
                    <td colSpan={4} className="pt-2 text-right text-red-500">Desconto {order.discount}% (sobre peças)</td>
                    <td className="pt-2 text-right text-red-500 whitespace-nowrap">- {brl(orderBreakdown(order).discountAmount)}</td>
                  </tr>
                )}
                {order.laborCost > 0 && (
                  <tr>
                    <td colSpan={4} className="pt-2 text-right text-ink-2">Mão de Obra</td>
                    <td className="pt-2 text-right text-ink whitespace-nowrap">{brl(order.laborCost)}</td>
                  </tr>
                )}
                {order.shippingCost > 0 && (
                  <tr>
                    <td colSpan={4} className="pt-2 text-right text-ink-2">Frete ({order.shippingMethod || 'Envio'})</td>
                    <td className="pt-2 text-right text-ink whitespace-nowrap">{brl(order.shippingCost)}</td>
                  </tr>
                )}
                <tr className="border-t-2 border-slate-800">
                  <td colSpan={4} className="pt-4 text-right font-bold text-ink text-lg">TOTAL</td>
                  <td className="pt-4 text-right font-bold text-brand-700 text-lg whitespace-nowrap">{brl(total)}</td>
                </tr>
                {order.paymentMethod && (
                  <tr>
                    <td colSpan={4} className="pt-3 text-right text-ink-2 font-medium">Forma de Pagamento</td>
                    <td className="pt-3 text-right text-ink font-semibold">{order.paymentMethod}</td>
                  </tr>
                )}
              </tfoot>
            </table>
          </div>

          {/* Terms & Signature */}
          <div className="mt-12 pt-8 border-t border-line">
            <div className="grid grid-cols-2 gap-12">
              <div className="text-xs text-muted text-justify">
                <p className="mb-2"><strong>Condições:</strong> Validade deste orçamento é de 10 dias.</p>
                <p>Toda manutenção e peças possuem garantia de 1 ano, exceto por mau uso.</p>
              </div>
              <div className="flex flex-col items-center justify-end">
                <div className="w-full border-b border-line-strong mb-2"></div>
                <p className="text-sm font-medium text-ink-2">Assinatura do Responsável</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="w-full mt-auto bg-gradient-to-r from-brand-50 to-teal-50 border-t border-brand-400 py-2">
          <div className="max-w-4xl mx-auto px-8">
            <div className="bg-surface rounded shadow-sm border border-line p-3">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-xs font-semibold text-ink-2 mb-1">Técnico Responsável</p>
                  <p className="text-sm font-semibold text-brand-700">{technicianData.name}</p>
                </div>
                <div className="flex items-center gap-4 text-xs text-ink-2">
                  <div className="flex items-center gap-1">
                    <svg className="w-3 h-3 text-muted" fill="currentColor" viewBox="0 0 20 20">
                      <path d="M2.003 5.884L10 9.882l7.997-3.998A2 2 0 0016 4H4a2 2 0 00-1.997 1.884z" />
                      <path d="M18 8.118l-8 4-8-4V14a2 2 0 002 2h12a2 2 0 002-2V8.118z" />
                    </svg>
                    <span className="font-medium">{technicianData.email}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <svg className="w-4 h-4 text-green-600" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                    </svg>
                    <span className="font-semibold text-green-700">{technicianData.phone}</span>
                  </div>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-line flex items-center justify-between">
                <p className="text-[10px] text-muted">MCI Assistência Técnica • www.mci.tv</p>
                <p className="text-[10px] text-ink-2 font-medium">Garantia de 1 ano em toda manutenção e peças</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const selectedCard = (id: string) => (selectedOrderId === id);
  const duplicateCount = localItems.length - new Set(localItems.map((i) => i.partId)).size;
  const filteredPending = pendingOrders.filter((o) => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return true;
    const cname = clients.find((c) => c.id === o.clientId)?.name ?? '';
    return [o.id, o.model, o.faultDescription, cname].some((v) => (v || '').toLowerCase().includes(q));
  });
  const entryDate = selectedOrder?.entryDate ? new Date(selectedOrder.entryDate) : null;
  const entryLabel = entryDate && !isNaN(entryDate.getTime()) ? entryDate.toLocaleDateString('pt-BR') : '—';

  // Estoque por linha: o que sobra para este orçamento = saldo físico − reservas de OUTROS documentos.
  const ownPending = selectedOrder ? pendingParts(selectedOrder) : new Map<string, number>();
  const freeFor = (partId: string) => {
    const part = parts.find((p) => p.id === partId);
    if (!part) return null;
    const others = (reservedAll.get(partId) ?? 0) - (ownPending.get(partId) ?? 0);
    return (Number(part.quantity) || 0) - others;
  };

  const PAYMENT_METHODS = [
    { id: 'Pix', icon: QrCode },
    { id: 'Cartão de Crédito', icon: CreditCard },
    { id: 'Cartão de Débito', icon: CreditCard },
    { id: 'Dinheiro', icon: Banknote },
    { id: 'Transferência', icon: Send },
    { id: 'Boleto', icon: FileText },
  ];

  const summaryRows = selectedOrder ? [
    { label: 'Peças', value: brl(sumItems(localItems)) },
    ...(breakdown && breakdown.discountAmount > 0 ? [{ label: `Desconto ${selectedOrder.discount}% (peças)`, value: `− ${brl(calculateDiscountAmount())}`, negative: true }] : []),
    ...(selectedOrder.laborCost > 0 ? [{ label: 'Mão de obra', value: brl(selectedOrder.laborCost) }] : []),
    ...((selectedOrder.shippingCost || 0) > 0 ? [{ label: 'Frete', value: brl(selectedOrder.shippingCost || 0) }] : []),
  ] : [];

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          .print-quote, .print-quote * {
            visibility: visible;
          }
          .print-quote {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            height: 100%;
            margin: 0;
            padding: 0;
            background: white;
            display: flex !important;
            flex-direction: column;
            page-break-after: avoid;
            page-break-inside: avoid;
          }
          @page {
            size: A4;
            margin: 0;
          }
          /* Force single page */
          html, body {
            height: 100%;
            overflow: hidden;
          }
          .print-quote {
            transform: scale(0.95);
            transform-origin: top center;
          }
        }
      `}</style>

      {/* Render Printable Component Hiddenly */}
      <div className="print-quote hidden">
        <PrintableQuote
          order={selectedOrder}
          client={selectedClient}
          parts={parts}
          total={calculateTotal()}
        />
      </div>

      <div className="print:hidden">
        <PageHeader title="Orçamentos" description="Monte o orçamento das OS em análise e envie para a aprovação do cliente." />
      </div>

      <div className="flex flex-col items-start gap-4 lg:flex-row lg:gap-6 print:hidden">
        {/* Fila de OS */}
        <aside className="w-full shrink-0 lg:sticky lg:top-4 lg:w-80" aria-label="OS pendentes de orçamento">
          <Card className="overflow-hidden">
            <CardHeader title="Pendentes de orçamento" description={`${pendingOrders.length} ${pendingOrders.length === 1 ? 'OS' : 'OS'} em análise ou aguardando aprovação`} />
            <div className="border-b border-line p-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={16} aria-hidden />
                <input
                  type="search" aria-label="Filtrar OS" placeholder="OS, modelo, cliente…"
                  value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)}
                  className="h-9 w-full rounded-lg border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
                />
              </div>
            </div>
            <ul className="max-h-96 space-y-1.5 overflow-y-auto p-2 lg:max-h-[calc(100vh-17rem)]">
              {filteredPending.map((order) => {
                const active = selectedCard(order.id);
                const cname = clients.find((c) => c.id === order.clientId)?.name;
                return (
                  <li key={order.id}>
                    <button
                      type="button" onClick={() => setSelectedOrderId(order.id)} aria-current={active ? 'true' : undefined}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${active ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-500/10' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2'}`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-medium text-muted">{order.id}</span>
                        <StatusBadge status={order.status} />
                      </div>
                      <p className="font-semibold leading-snug text-ink">{order.model}</p>
                      {cname && <p className="truncate text-xs text-ink-2">{cname}</p>}
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted">{order.faultDescription}</p>
                    </button>
                  </li>
                );
              })}
              {filteredPending.length === 0 && (
                <li className="px-3 py-8 text-center text-sm text-muted">
                  {pendingOrders.length === 0 ? 'Nenhum equipamento aguardando orçamento.' : 'Nenhuma OS encontrada para essa busca.'}
                </li>
              )}
            </ul>
          </Card>
        </aside>

        {/* Montagem do orçamento */}
        <div className="min-w-0 flex-1">
          {selectedOrder ? (
            <div className="grid items-start gap-4 min-[1700px]:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0 space-y-4">
                {/* Cabeçalho da OS */}
                <Card className="overflow-hidden">
                  <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                    <div className="min-w-0">
                      <h2 className="text-2xl font-bold tracking-tight text-ink">Orçamento #{selectedOrder.id}</h2>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <StatusBadge status={selectedOrder.status} />
                        <Badge tone={selectedOrder.serviceType === 'Warranty' ? 'brand' : 'neutral'}>{selectedOrder.serviceType === 'Warranty' ? 'Garantia' : 'Serviço pago'}</Badge>
                      </div>
                      {can(user, 'billing.send') && selectedOrder.serviceType !== 'Warranty' && !canSendQuote(selectedOrder) && (
                        <p className="mt-2 text-xs text-muted">O envio ao faturamento libera depois que o cliente aprovar o orçamento.</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <IconButton label="Imprimir orçamento" variant="secondary" onClick={() => window.print()}><Printer size={18} /></IconButton>
                      {!locked && <Button variant="secondary" icon={<Save size={16} />} onClick={handleSaveQuote}>Salvar</Button>}
                      {!locked && <Button icon={<Send size={16} />} onClick={handleSendForApproval}>Enviar p/ aprovação</Button>}
                      <QuoteBillingButton order={selectedOrder} client={selectedClient ?? undefined} beforeOpen={locked ? undefined : saveForBilling} />
                    </div>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line bg-surface-2/60 px-5 py-4 md:grid-cols-4">
                    <div className="col-span-2 min-w-0"><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Cliente</dt><dd className="mt-0.5 break-words text-sm font-medium text-ink">{selectedClient?.name || '—'}</dd></div>
                    <div className="col-span-2 min-w-0"><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Equipamento</dt><dd className="mt-0.5 truncate text-sm font-medium text-ink">{selectedOrder.model}</dd></div>
                    <div className="min-w-0 md:col-span-2"><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Nº de série</dt><dd className="mt-0.5 truncate font-mono text-[13px] text-ink">{selectedOrder.serialNumber || '—'}</dd></div>
                    <div className="min-w-0 md:col-span-2"><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Entrada</dt><dd className="mt-0.5 text-sm font-medium text-ink">{entryLabel}</dd></div>
                    <div className="col-span-2 min-w-0 md:col-span-4"><dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">Defeito relatado</dt><dd className="mt-0.5 text-sm text-ink-2">{selectedOrder.faultDescription || '—'}</dd></div>
                  </dl>
                </Card>

                {locked && <LockedOrderBanner order={selectedOrder} />}
                <BillingReturnBanner orderId={selectedOrder.id} />

                {/* Os campos abaixo ficam travados (fieldset disabled) quando a OS já foi entregue. */}
                <fieldset disabled={locked} className="m-0 min-w-0 space-y-4 border-0 p-0">
                {/* Laudo */}
                <Card>
                  <CardHeader title="Relatório técnico" description="Laudo do equipamento. Aparece no orçamento impresso." />
                  <CardBody>
                    <Textarea
                      aria-label="Relatório técnico" rows={5} placeholder="Descreva o laudo técnico do equipamento…"
                      value={technicalReport}
                      onChange={(e) => handleTechnicalReportChange(e.target.value)}
                      onBlur={handleTechnicalReportBlur}
                      className="resize-y"
                    />
                  </CardBody>
                </Card>

                {/* Peças */}
                <Card>
                  <CardHeader
                    title="Peças e componentes"
                    description="O orçamento aprovado reserva as peças; o saldo só baixa quando o técnico confirma o uso na bancada."
                    action={duplicateCount > 0 ? <Button variant="ghost" size="sm" icon={<Sparkles size={14} />} onClick={handleCleanupDuplicates}>Limpar duplicatas</Button> : undefined}
                  />
                  <CardBody className="space-y-4">
                    <div
                      className="relative"
                      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setShowPartDropdown(false); }}
                      onKeyDown={(e) => { if (e.key === 'Escape') setShowPartDropdown(false); }}
                    >
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={16} aria-hidden />
                      <input
                        type="text" role="combobox" aria-expanded={showPartDropdown && filteredParts.length > 0} aria-label="Buscar peça para adicionar"
                        placeholder="Adicionar peça: nome, SKU interno ou do fabricante…"
                        value={partSearch}
                        onChange={(e) => { setPartSearch(e.target.value); setShowPartDropdown(true); }}
                        onFocus={() => setShowPartDropdown(true)}
                        className="h-10 w-full rounded-lg border border-line-strong bg-surface pl-9 pr-9 text-sm text-ink placeholder:text-muted focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
                      />
                      {partSearch && (
                        <button type="button" aria-label="Limpar busca" onClick={() => { setPartSearch(''); setShowPartDropdown(false); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink">
                          <X size={14} aria-hidden />
                        </button>
                      )}
                      {showPartDropdown && partSearch.trim() !== '' && (
                        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-surface shadow-lg">
                          {filteredParts.length === 0 && <p className="px-4 py-3 text-sm text-muted">Nenhuma peça encontrada.</p>}
                          {filteredParts.slice(0, 20).map((part) => {
                            const a = availabilityOf(part, reservedAll);
                            return (
                              <button key={part.id} type="button" onClick={() => handleAddItem(part.id)} className="flex w-full items-center justify-between gap-3 border-b border-line px-4 py-2.5 text-left last:border-b-0 hover:bg-surface-2 focus:bg-surface-2 focus:outline-none">
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-medium text-ink">{part.name}</span>
                                  <span className="block truncate font-mono text-xs text-muted">{part.code}{part.skuManufacturer ? ` · fab. ${part.skuManufacturer}` : ''}</span>
                                </span>
                                <span className="shrink-0 text-right">
                                  <span className="block text-sm font-semibold tabular-nums text-ink">{brl(part.price)}</span>
                                  <span className={`block text-xs tabular-nums ${a.available <= 0 ? 'font-semibold text-red-600' : 'text-muted'}`}>{a.available <= 0 ? 'sem saldo livre' : `disp. ${a.available}`}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-line">
                      <table className="w-full min-w-[640px] text-left text-sm">
                        <thead className="bg-surface-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
                          <tr>
                            <th scope="col" className="px-4 py-2.5">Item</th>
                            <th scope="col" className="w-24 px-3 py-2.5 text-right">Qtd</th>
                            <th scope="col" className="w-32 px-3 py-2.5 text-right">Unitário</th>
                            <th scope="col" className="w-32 px-3 py-2.5 text-right">Total</th>
                            <th scope="col" className="w-12 px-2 py-2.5"><span className="sr-only">Remover</span></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {localItems.map((item, idx) => {
                            const part = parts.find((p) => p.id === item.partId);
                            const free = freeFor(item.partId);
                            const need = pendingQty(item);
                            const short = free !== null && need > free;
                            return (
                              <tr key={`${item.partId}-${idx}`}>
                                <td className="px-4 py-3">
                                  <p className="font-medium text-ink">{part ? part.name : 'Item customizado / excluído'}</p>
                                  <p className="font-mono text-xs text-muted">{part ? `${part.code}${part.skuManufacturer ? ` · fab. ${part.skuManufacturer}` : ''}` : `ID: ${item.partId}`}</p>
                                  {part && free !== null && (
                                    short
                                      ? <p className="mt-1"><Badge tone="warning" dot>Faltam {need - Math.max(0, free)} un · disp. {Math.max(0, free)}</Badge></p>
                                      : <p className="mt-0.5 text-xs text-muted">disp. {free} un</p>
                                  )}
                                </td>
                                <td className="px-3 py-3 text-right">
                                  <Input aria-label={`Quantidade de ${part?.name ?? 'item'}`} type="number" min={1} className="ml-auto w-20 text-right tabular-nums" value={item.quantity} onChange={(e) => handleItemQtyChange(idx, parseInt(e.target.value) || 1)} />
                                </td>
                                <td className="px-3 py-3 text-right">
                                  <Input aria-label={`Valor unitário de ${part?.name ?? 'item'}`} type="number" min={0} step="0.01" className="ml-auto w-28 text-right font-medium tabular-nums" value={item.unitPrice} onChange={(e) => handleItemPriceChange(idx, e.target.value)} onBlur={() => handleItemPriceBlur(idx)} />
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-ink">{brl(item.unitPrice * item.quantity)}</td>
                                <td className="px-2 py-3 text-center"><IconButton size="sm" label={`Remover ${part?.name ?? 'item'}`} className="hover:!text-red-600" onClick={() => handleRemoveItem(idx)}><Trash2 size={16} /></IconButton></td>
                              </tr>
                            );
                          })}
                          {localItems.length === 0 && (
                            <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-muted">Nenhuma peça adicionada. Use a busca acima para incluir peças no orçamento.</td></tr>
                          )}
                        </tbody>
                        {localItems.length > 0 && (
                          <tfoot>
                            <tr className="border-t border-line bg-surface-2/60">
                              <td colSpan={3} className="px-4 py-2.5 text-right text-sm text-ink-2">Subtotal das peças</td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-ink">{brl(sumItems(localItems))}</td>
                              <td />
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </CardBody>
                </Card>

                {/* Serviço, envio e desconto */}
                <Card>
                  <CardHeader title="Serviço, envio e desconto" />
                  <CardBody className="space-y-5">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                      <Field label="Mão de obra (R$)">{(p) => <Input {...p} type="number" min={0} step="0.01" className="text-right font-medium tabular-nums" value={laborCostLocal} onChange={(e) => setLaborCostLocal(e.target.value)} onBlur={handleLaborBlur} />}</Field>
                      <Field label="Desconto nas peças (%)">{(p) => <Input {...p} type="number" min={0} max={100} step="0.1" className="text-right font-medium tabular-nums" value={discountLocal} onChange={(e) => setDiscountLocal(e.target.value)} onBlur={handleDiscountBlur} />}</Field>
                      <Field label="Método de envio">
                        {(p) => (
                          <Select {...p} value={selectedOrder.shippingMethod || ''} onChange={(e) => handleShippingChangeLocal(e.target.value)}>
                            <option value="">Selecione…</option>
                            <option value="Correios - PAC">Correios - PAC</option>
                            <option value="Correios - Sedex">Correios - Sedex</option>
                            <option value="Transportadora">Transportadora</option>
                            <option value="Retirada">Retirada no local</option>
                            <option value="Entrega Própria">Entrega própria</option>
                          </Select>
                        )}
                      </Field>
                      <Field label="Frete (R$)">{(p) => <Input {...p} type="number" min={0} step="0.01" className="text-right font-medium tabular-nums" value={shippingCostLocal} onChange={(e) => setShippingCostLocal(e.target.value)} onBlur={handleShippingBlur} />}</Field>
                    </div>
                    <Field label="Descrição do serviço / mão de obra" hint="Esta descrição aparece no orçamento impresso.">
                      {(p) => <Textarea {...p} rows={4} placeholder="Descreva detalhadamente o serviço a ser realizado…" className="resize-y" value={laborDescription} onChange={(e) => handleLaborDescriptionChange(e.target.value)} onBlur={handleLaborDescriptionBlur} />}
                    </Field>
                  </CardBody>
                </Card>

                {/* Pagamento */}
                <Card>
                  <CardHeader title="Forma de pagamento" />
                  <CardBody className="space-y-5">
                    <div role="radiogroup" aria-label="Forma de pagamento" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                      {PAYMENT_METHODS.map((method) => {
                        const isSelected = !!selectedOrder.paymentMethod?.startsWith(method.id);
                        return (
                          <button
                            key={method.id} type="button" role="radio" aria-checked={isSelected}
                            onClick={() => updateOrder({ ...selectedOrder, paymentMethod: method.id === 'Cartão de Crédito' ? `${method.id} (${installments}x)` : method.id })}
                            className={`flex flex-col items-center justify-center gap-2 rounded-xl border px-2 py-4 text-center transition-colors ${isSelected ? 'border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-500 dark:bg-brand-500/15 dark:text-brand-300' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-2'}`}
                          >
                            <method.icon size={22} aria-hidden />
                            <span className="text-xs font-semibold leading-tight">{method.id}</span>
                          </button>
                        );
                      })}
                    </div>

                    {selectedOrder.paymentMethod?.startsWith('Cartão de Crédito') && (
                      <Field label="Parcelamento" className="max-w-sm">
                        {(p) => (
                          <Select {...p} value={installments} onChange={(e) => { const val = parseInt(e.target.value); setInstallments(val); updateOrder({ ...selectedOrder, paymentMethod: `Cartão de Crédito (${val}x)` }); }}>
                            {[...Array(12)].map((_, i) => (
                              <option key={i + 1} value={i + 1}>{i + 1}x {i === 0 ? '(à vista)' : `de ${brl(calculateTotal() / (i + 1))}`}</option>
                            ))}
                          </Select>
                        )}
                      </Field>
                    )}

                    <div className="rounded-xl border border-line bg-surface-2/60 p-4">
                      <p className="mb-3 text-sm font-semibold text-ink">Comprovante de pagamento</p>
                      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                        <label className={`relative inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-surface-2 focus-within:ring-2 focus-within:ring-brand-500/40 ${uploadingProof ? 'pointer-events-none opacity-50' : ''}`}>
                          {uploadingProof ? 'Enviando…' : 'Escolher arquivo'}
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={uploadingProof} onChange={handlePaymentProofUpload} className="sr-only" />
                        </label>
                        {isLegacyBlobProof(selectedOrder.paymentProofUrl) ? (
                          <p className="max-w-xs text-xs text-amber-700 dark:text-amber-300">O comprovante anterior foi perdido (era um link temporário do navegador). Envie o arquivo novamente.</p>
                        ) : selectedOrder.paymentProofUrl ? (
                          <button type="button" onClick={handleViewPaymentProof} className="inline-flex items-center gap-2 rounded-lg border border-brand-200 bg-surface px-3 py-2 text-sm font-semibold text-brand-700 hover:underline dark:border-brand-500/30 dark:text-brand-300">
                            <Check size={16} aria-hidden /> <FileText size={16} aria-hidden /> Ver comprovante
                          </button>
                        ) : (
                          <p className="text-xs text-muted">Nenhum arquivo enviado.</p>
                        )}
                      </div>
                    </div>
                  </CardBody>
                </Card>
                </fieldset>
              </div>

              {/* Resumo */}
              <aside aria-label="Resumo do orçamento" className="min-[1700px]:sticky min-[1700px]:top-4">
                <Card className="overflow-hidden">
                  <CardHeader title="Resumo do orçamento" />
                  <dl className="space-y-2.5 px-5 py-4 text-sm">
                    {summaryRows.map((r) => (
                      <div key={r.label} className="flex items-center justify-between gap-4">
                        <dt className="text-ink-2">{r.label}</dt>
                        <dd className={`tabular-nums ${'negative' in r && r.negative ? 'text-red-600' : 'text-ink'}`}>{r.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="border-t border-line bg-surface-2/60 px-5 py-4">
                    <div className="flex items-end justify-between gap-4">
                      <span className="text-sm font-semibold text-ink-2">Total</span>
                      <span className="text-3xl font-bold tabular-nums tracking-tight text-ink">{brl(calculateTotal())}</span>
                    </div>
                    {selectedOrder.paymentMethod && <p className="mt-2 text-xs text-muted">Pagamento: {selectedOrder.paymentMethod}</p>}
                  </div>
                  <div className="flex flex-col gap-2 border-t border-line p-4">
                    {!locked && <Button icon={<Send size={16} />} onClick={handleSendForApproval}>Enviar p/ aprovação</Button>}
                    <div className={locked ? '' : 'grid grid-cols-2 gap-2'}>
                      {!locked && <Button variant="secondary" icon={<Save size={16} />} onClick={handleSaveQuote}>Salvar</Button>}
                      <Button variant="secondary" icon={<Printer size={16} />} onClick={() => window.print()} className={locked ? 'w-full' : ''}>Imprimir</Button>
                    </div>
                  </div>
                </Card>
              </aside>
            </div>
          ) : (
            <Card>
              <EmptyState
                icon={<FileText size={24} aria-hidden />}
                title="Selecione uma OS para montar o orçamento"
                description="Escolha uma ordem de serviço na lista ao lado para lançar laudo, peças, mão de obra e forma de pagamento."
              />
            </Card>
          )}
        </div>
      </div>
      {selectedOrder && (
        <NotifyClient
          open={notifyOpen} onClose={() => setNotifyOpen(false)} order={selectedOrder}
          client={clients.find((c) => c.id === selectedOrder.clientId)} settings={settings}
        />
      )}
    </div>
  );
};

export default Quotes;
