import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { OrderStatus, ServiceOrder } from '../types';
import { orderBreakdown, brl } from '../lib/money';
import { CheckCircle2, Clock, Wrench, Package, Truck, MessageCircle, AlertCircle, X } from 'lucide-react';
import { toast, confirmAction } from '../components/ui';
import { trackingLink } from '../lib/logistics';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const Tracking = () => {
    const { osId } = useParams();
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token');

    const [order, setOrder] = useState<ServiceOrder | null>(null);
    const [settings, setSettings] = useState<any>(null);
    // Andamento do conserto exibido ao cliente: etapas visíveis e datas de cada status.
    const [repair, setRepair] = useState<{ steps: { phase: string; title: string; done: boolean; doneAt?: string }[]; history: { status: string; at: string }[] }>({ steps: [], history: [] });
    // Fotos que o técnico liberou para o cliente (miniaturas entregues pelo banco, validadas pelo token).
    const [photos, setPhotos] = useState<{ caption?: string; at: string; step?: string; image: string }[]>([]);
    const [zoom, setZoom] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const fetchOrder = async () => {
            try {
                if (!osId || !token || !UUID_RE.test(token)) {
                    setError('Link de rastreio inválido ou incompleto.');
                    return;
                }

                // O acesso público passa por uma função do banco que devolve só os
                // dados desta OS (validada pelo token) — nunca as tabelas inteiras.
                const { data, error: rpcError } = await supabase.rpc('get_tracking_order', {
                    p_order_id: osId,
                    p_token: token
                });

                if (rpcError) throw rpcError;
                if (!data) {
                    setError('Ordem de Serviço não encontrada ou token inválido.');
                    return;
                }

                const o = data.order;
                const contact = data.settings || {};
                setSettings({
                    techPhone: contact.tech_phone,
                    techEmail: contact.tech_email,
                    techName: contact.tech_name
                });

                const itemsWithDetails = (data.items || []).map((item: any) => ({
                    quantity: item.quantity,
                    unitPrice: Number(item.unit_price),
                    partName: item.part_name,
                    partCode: item.part_code
                }));

                const mappedOrder: ServiceOrder & { itemsWithDetails?: any[] } = {
                    id: o.id,
                    clientId: '', // o rastreio público não recebe dados do cliente
                    model: o.model,
                    serialNumber: o.serial_number || '',
                    condition: o.condition || '',
                    faultDescription: o.fault_description || '',
                    accessories: o.accessories || [],
                    entryDate: o.entry_date,
                    status: o.status as OrderStatus,
                    serviceType: o.service_type,
                    items: [],
                    itemsWithDetails,
                    laborCost: Number(o.labor_cost) || 0,
                    laborDescription: o.labor_description || '',
                    shippingCost: Number(o.shipping_cost) || 0,
                    shippingMethod: o.shipping_method,
                    discount: Number(o.discount) || 0,
                    photos: o.photos || [],
                    technicalReport: o.technical_report,
                    trackingToken: token,
                    shippingCarrier: o.shipping_carrier || undefined,
                    shippingCode: o.shipping_code || undefined,
                    shippingUrl: o.shipping_url || undefined,
                    shippedAt: o.shipped_at || undefined,
                    deliveryEta: o.delivery_eta || undefined,
                };
                setRepair({
                    steps: (data.steps || []).map((st: any) => ({ phase: st.phase, title: st.title, done: !!st.done, doneAt: st.done_at || undefined })),
                    history: data.history || [],
                });
                setOrder(mappedOrder as any);

                // Fotos são um extra: se a função ainda não existir no banco, o resto da página segue normal.
                supabase.rpc('get_tracking_photos', { p_order_id: osId, p_token: token })
                    .then(({ data: ph, error: phErr }) => { if (!phErr && Array.isArray(ph)) setPhotos(ph); });
            } catch (err: any) {
                console.error('Error fetching tracking data:', err);
                setError('Ocorreu um erro ao buscar os dados. Tente novamente mais tarde.');
            } finally {
                setLoading(false);
            }
        };

        fetchOrder();
    }, [osId, token]);

    const handleApproval = async (approved: boolean) => {
        if (!order) return;
        
        const confirmMsg = approved 
            ? "Você autoriza a manutenção conforme este orçamento? O equipamento entra na fila de manutenção, na ordem de autorização."
            : "Tem certeza que deseja RECUSAR este orçamento?";
            
        if (!(await confirmAction({
            title: approved ? 'Autorizar manutenção' : 'Recusar orçamento',
            message: confirmMsg,
            danger: !approved,
            confirmLabel: approved ? 'Autorizar' : 'Recusar',
        }))) return;

        const newStatus = approved ? OrderStatus.WAITING_MAINTENANCE : OrderStatus.RETURN;
        
        try {
            setLoading(true);
            const { data: applied, error } = await supabase.rpc('update_order_status_public', {
                p_order_id: order.id,
                p_token: token,
                p_new_status: newStatus
            });

            if (error) {
                console.error(error);
                throw new Error('Falha ao atualizar o status');
            }

            // O banco só aceita aprovar/recusar enquanto a OS aguarda aprovação.
            if (applied !== true) {
                toast.info('Este orçamento já foi respondido ou não está mais aguardando aprovação. A página será atualizada.');
                setTimeout(() => window.location.reload(), 2500); // dá tempo de ler o aviso
                return;
            }

            setOrder({...order, status: newStatus});
            toast.success(approved ? 'Orçamento aprovado com sucesso!' : 'Orçamento recusado.');
        } catch(err) {
            console.error(err);
            toast.error('Erro ao processar sua resposta. Tente novamente ou contate o suporte.');
        } finally {
            setLoading(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-surface-2 flex flex-col items-center justify-center p-4">
                <div className="w-12 h-12 border-4 border-brand-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="mt-4 text-ink-2 font-medium">Buscando sua manutenção...</p>
            </div>
        );
    }

    if (error || !order) {
        return (
            <div className="min-h-screen bg-surface-2 flex flex-col items-center justify-center p-6 text-center">
                <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-4">
                    <AlertCircle size={32} />
                </div>
                <h1 className="text-xl font-bold text-ink mb-2">Ops! Algo deu errado.</h1>
                <p className="text-ink-2 mb-6">{error}</p>
                <button
                    onClick={() => window.location.reload()}
                    className="bg-brand-600 text-white px-6 py-2 rounded-lg font-bold"
                >
                    Tentar Novamente
                </button>
            </div>
        );
    }

    const steps = [
        { status: OrderStatus.PENDING, label: 'Recebido', icon: Clock, desc: 'Equipamento deu entrada na assistência.' },
        { status: OrderStatus.DIAGNOSING, label: 'Em Análise', icon: Search, desc: 'Técnico está verificando o defeito.' },
        { status: OrderStatus.WAITING_APPROVAL, label: 'Orçamento', icon: AlertCircle, desc: 'Aguardando sua aprovação.' },
        { status: OrderStatus.WAITING_MAINTENANCE, label: 'Aprovado', icon: CheckCircle2, desc: 'Orçamento aprovado. Seu equipamento está na fila de manutenção.' },
        { status: OrderStatus.IN_REPAIR, label: 'Manutenção', icon: Wrench, desc: 'Serviço sendo executado.' },
        { status: OrderStatus.COMPLETED, label: 'Pronto', icon: CheckCircle2, desc: 'Equipamento pronto para retirada.' },
        { status: OrderStatus.DELIVERED, label: 'Entregue', icon: Truck, desc: 'Manutenção finalizada com sucesso.' },
    ];

    // "Aguardando Peça" acontece durante a manutenção: mostra a etapa de manutenção como atual.
    const currentStepIndex = steps.findIndex(s => s.status === (order.status === OrderStatus.WAITING_PARTS ? OrderStatus.IN_REPAIR : order.status));

    // Data em que cada status foi atingido (a última vez, se a OS voltou atrás).
    const statusDate = new Map<string, string>();
    repair.history.forEach((h) => statusDate.set(h.status, h.at));
    const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');
    const stepsDone = repair.steps.filter((x) => x.done).length;
    const stepsPercent = repair.steps.length ? Math.round((stepsDone / repair.steps.length) * 100) : 0;
    const phases = [...new Set(repair.steps.map((x) => x.phase))];

    // Valores pela regra única do sistema (desconto em % sobre as peças).
    const pricing = orderBreakdown({ ...order, items: (order as any).itemsWithDetails || [] });

    return (
        <div className="min-h-screen bg-surface-2 pb-20">
            {/* Header */}
            <div className="bg-surface border-b px-6 py-8 text-center shadow-sm">
                <img src="/mci-logo.png" alt="MCI" className="h-12 mx-auto mb-4" />
                <h1 className="text-2xl font-bold text-ink">Acompanhamento</h1>
                <p className="text-muted font-mono text-sm leading-none mt-1">OS: {order.id}</p>
            </div>

            <div className="max-w-md mx-auto p-6 space-y-6">
                {/* Unit Info Card */}
                <div className="bg-surface p-6 rounded-2xl shadow-sm border border-line">
                    <div className="flex justify-between items-start mb-4">
                        <div>
                            <p className="text-xs font-bold text-muted uppercase tracking-widest">Equipamento</p>
                            <h2 className="text-lg font-bold text-ink">{order.model}</h2>
                            <p className="text-sm text-muted font-mono">NS: {order.serialNumber}</p>
                        </div>
                        <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${order.serviceType === 'Warranty' ? 'bg-brand-100 text-brand-700' : 'bg-brand-100 text-brand-700'
                            }`}>
                            {order.serviceType === 'Warranty' ? 'Garantia' : 'Orçamento'}
                        </span>
                    </div>

                    <div className="pt-4 border-t border-line">
                        <p className="text-xs font-bold text-muted uppercase tracking-widest mb-1">Entrada</p>
                        <p className="text-ink-2 font-medium">{new Date(order.entryDate).toLocaleDateString()} às {new Date(order.entryDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                </div>
                {/* Envio ao cliente: transportadora + rastreio */}
                {order.shippedAt && (() => {
                    const link = trackingLink({ carrier: order.shippingCarrier, code: order.shippingCode, url: order.shippingUrl });
                    return (
                        <div className="bg-surface p-6 rounded-2xl shadow-sm border border-green-500/40" aria-label="Envio">
                            <h3 className="text-lg font-bold text-ink mb-1 flex items-center gap-2"><Truck size={20} aria-hidden /> Seu equipamento foi enviado</h3>
                            <p className="text-sm text-ink-2">
                                Enviado em {new Date(order.shippedAt).toLocaleDateString('pt-BR')}{order.shippingCarrier ? <> por <b>{order.shippingCarrier}</b></> : ''}.
                                {order.deliveryEta ? <> Previsão de entrega: <b>{order.deliveryEta.split('-').reverse().join('/')}</b>.</> : ''}
                            </p>
                            {order.shippingCode && (
                                <div className="mt-3 rounded-lg border border-line bg-surface-2/60 p-3">
                                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">Código de rastreio</p>
                                    <p className="mt-1 font-mono text-lg font-semibold text-ink">{order.shippingCode}</p>
                                    <div className="mt-2 flex flex-wrap gap-2">
                                        {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">Rastrear a entrega</a>}
                                        <button type="button" className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink-2 hover:bg-surface-2"
                                            onClick={async () => { try { await navigator.clipboard.writeText(order.shippingCode!); toast.success('Código copiado.'); } catch { toast.error('Não foi possível copiar.'); } }}>
                                            Copiar código
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })()}
                {/* Quote Approval Block */}
                {order.status === OrderStatus.WAITING_APPROVAL && (
                    <div className="bg-surface p-6 rounded-2xl shadow-sm border-2 border-brand-500 relative overflow-hidden animate-in fade-in slide-in-from-bottom-4">
                        <div className="absolute top-0 right-0 bg-brand-500 text-white text-[10px] font-bold px-3 py-1 rounded-bl-lg uppercase tracking-wider">Ação Necessária</div>
                        <h3 className="text-lg font-bold text-ink mb-4 mt-2 flex items-center gap-2">
                            Aprovação de Orçamento
                        </h3>
                        
                        <div className="space-y-3 mb-6">
                            {(order as any).itemsWithDetails?.map((item: any, idx: number) => (
                                <div key={idx} className="flex justify-between items-center text-sm border-b border-line pb-2">
                                    <div>
                                        <p className="font-medium text-ink-2">{item.partName}</p>
                                        <p className="text-xs text-muted">{item.quantity}x {brl(item.unitPrice)}</p>
                                    </div>
                                    <p className="font-medium text-ink">{brl((item.quantity * item.unitPrice))}</p>
                                </div>
                            ))}

                            {order.laborCost > 0 && (
                                <div className="flex justify-between items-center text-sm border-b border-line pb-2 pt-2">
                                    <p className="font-medium text-ink-2">Mão de Obra</p>
                                    <p className="font-medium text-ink">{brl(order.laborCost)}</p>
                                </div>
                            )}

                            {(order.shippingCost || 0) > 0 && (
                                <div className="flex justify-between items-center text-sm border-b border-line pb-2 pt-2">
                                    <p className="font-medium text-ink-2">Frete ({order.shippingMethod || 'Envio'})</p>
                                    <p className="font-medium text-ink">{brl((order.shippingCost || 0))}</p>
                                </div>
                            )}

                            {(order.discount || 0) > 0 && (
                                <div className="flex justify-between items-center text-sm border-b border-line pb-2 pt-2 text-red-500">
                                    <p className="font-medium">Desconto</p>
                                    <p className="font-medium">- {brl(pricing.discountAmount)}</p>
                                </div>
                            )}
                        </div>

                        <div className="bg-surface-2 p-4 rounded-xl flex justify-between items-center mb-6">
                            <p className="text-ink-2 font-medium">Total</p>
                            <p className="text-xl font-bold text-brand-700">
                                {brl(pricing.total)}
                            </p>
                        </div>

                        <div className="flex gap-3">
                            <button 
                                onClick={() => handleApproval(false)}
                                className="flex-1 py-3 px-4 border border-red-200 text-red-600 rounded-xl font-bold hover:bg-red-50 transition-colors"
                            >
                                Recusar
                            </button>
                            <button 
                                onClick={() => handleApproval(true)}
                                className="flex-1 py-3 px-4 bg-brand-600 text-white rounded-xl font-bold shadow-lg shadow-brand-500/30 hover:bg-brand-700 transition-colors"
                            >
                                Autorizar manutenção
                            </button>
                        </div>
                    </div>
                )}

                {/* Timeline */}
                <div className="bg-surface p-6 rounded-2xl shadow-sm border border-line">
                    <h3 className="text-sm font-bold text-ink mb-6 flex items-center gap-2">
                        Status do Reparo
                    </h3>

                    <div className="space-y-4">
                        {steps.map((step, index) => {
                            const isPast = index < currentStepIndex;
                            const isCurrent = index === currentStepIndex;
                            const isFuture = index > currentStepIndex;
                            const Icon = step.icon;

                            return (
                                <div key={step.status} className="flex gap-4 relative">
                                    {/* Line connecting steps */}
                                    {index < steps.length - 1 && (
                                        <div className={`absolute left-[11px] top-6 w-[2px] h-full ${isPast ? 'bg-brand-500' : 'bg-surface-2'
                                            }`}></div>
                                    )}

                                    <div className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 border-2 ${isPast ? 'bg-brand-500 border-brand-500 text-white' :
                                        isCurrent ? 'bg-surface border-brand-500 text-brand-500' :
                                            'bg-surface border-line text-muted'
                                        }`}>
                                        {isPast ? <CheckCircle2 size={14} /> : <div className={`w-2 h-2 rounded-full ${isCurrent ? 'bg-brand-500' : 'bg-line'}`}></div>}
                                    </div>

                                    <div className={`flex-1 pb-4 ${isFuture ? 'opacity-40' : ''}`}>
                                        <h4 className={`text-sm font-bold leading-tight ${isCurrent ? 'text-brand-700' : 'text-ink'}`}>
                                            {step.label}
                                        </h4>
                                        {!isFuture && statusDate.get(step.status) && (
                                            <p className="text-xs text-muted">{fmtDate(statusDate.get(step.status))}</p>
                                        )}
                                        {isCurrent && (
                                            <p className="text-xs text-muted mt-1">{step.desc}</p>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Andamento etapa por etapa (checklist do técnico) */}
                {repair.steps.length > 0 && (
                    <div className="bg-surface p-6 rounded-2xl shadow-sm border border-line">
                        <h3 className="text-sm font-bold text-ink mb-1">Andamento do conserto</h3>
                        <p className="text-xs text-muted mb-3">{stepsDone} de {repair.steps.length} etapas concluídas</p>
                        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stepsPercent} aria-label="Progresso do conserto" className="h-2 rounded-full bg-surface-2 overflow-hidden mb-5">
                            <div className={`h-full rounded-full ${stepsPercent === 100 ? 'bg-green-500' : 'bg-brand-500'}`} style={{ width: `${stepsPercent}%` }} />
                        </div>
                        <div className="space-y-4">
                            {phases.map((phase) => (
                                <div key={phase}>
                                    <p className="text-[11px] font-bold uppercase tracking-widest text-muted mb-1.5">{phase}</p>
                                    <ul className="space-y-1.5">
                                        {repair.steps.filter((x) => x.phase === phase).map((x, i) => (
                                            <li key={i} className="flex items-start gap-2 text-sm">
                                                {x.done
                                                    ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-600" aria-label="Concluída" />
                                                    : <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-line-strong" aria-label="Pendente" />}
                                                <span className={x.done ? 'text-ink-2' : 'text-muted'}>{x.title}</span>
                                                {x.done && x.doneAt && <span className="ml-auto shrink-0 text-xs text-muted">{fmtDate(x.doneAt)}</span>}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {photos.length > 0 && (
                    <div className="bg-surface p-6 rounded-2xl shadow-sm border border-line">
                        <h3 className="text-sm font-bold text-ink mb-3">Fotos do reparo</h3>
                        <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {photos.map((p, i) => (
                                <li key={i}>
                                    <button type="button" onClick={() => setZoom(i)} aria-label={`Ampliar foto${p.caption ? ': ' + p.caption : ''}`}
                                        className="block w-full overflow-hidden rounded-xl border border-line bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
                                        <img src={p.image} alt={p.caption || 'Foto do reparo'} loading="lazy" className="aspect-square w-full object-cover" />
                                    </button>
                                    {(p.caption || p.step) && <p className="mt-1 text-xs text-muted line-clamp-2">{p.caption || p.step}</p>}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {zoom !== null && photos[zoom] && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Foto ampliada" onClick={() => setZoom(null)}>
                        <button type="button" onClick={() => setZoom(null)} aria-label="Fechar" className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"><X size={20} /></button>
                        <img src={photos[zoom].image} alt={photos[zoom].caption || 'Foto do reparo'} className="max-h-full max-w-full rounded-lg object-contain" />
                    </div>
                )}

                {/* Technical Report if finished or diagnosing */}
                {order.technicalReport && (
                    <div className="bg-brand-50 p-6 rounded-2xl border border-brand-100">
                        <h3 className="text-sm font-bold text-brand-800 mb-2 flex items-center gap-2">
                            Laudo do Técnico
                        </h3>
                        <p className="text-brand-900 text-sm leading-relaxed whitespace-pre-wrap">
                            {order.technicalReport}
                        </p>
                    </div>
                )}

                {/* WhatsApp Help */}
                <a
                    href={`https://wa.me/${settings?.techPhone || '5511999999999'}?text=Olá, gostaria de falar sobre minha OS: ${order.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-3 bg-brand-600 text-white p-4 rounded-2xl font-bold shadow-lg shadow-brand-500/20 active:scale-95 transition-transform"
                >
                    <MessageCircle size={24} />
                    Falar com o Técnico
                </a>
            </div>

            <footer className="text-center p-8 text-muted text-xs">
                MCI Assistência Técnica Oficial <br />
                Todos os direitos reservados
            </footer>
        </div>
    );
};

// Simple Search Icon replacement since I forgot to import it
const Search = ({ size }: { size: number }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
);

export default Tracking;
