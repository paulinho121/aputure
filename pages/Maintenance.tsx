import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { Download, Database, Server, Users, Wrench, Package, AlertTriangle, CheckCircle, Loader2, Mail, Phone } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { StorageUsageCard } from '../components/team/StorageUsageCard';
import { BillingConnectionCard } from '../components/billing/BillingConnectionCard';

const Maintenance = () => {
    const { settings, updateSettings } = useApp();
    const [loading, setLoading] = useState<string | null>(null);
    const [message, setMessage] = useState<{ type: 'success' | 'informative' | 'error'; text: string } | null>(null);
    const [firstError, setFirstError] = useState<string | null>(null);
    const [techData, setTechData] = useState({
        techName: settings?.techName || '',
        techEmail: settings?.techEmail || '',
        techPhone: settings?.techPhone || ''
    });

    // Update local state when settings are loaded from context
    React.useEffect(() => {
        if (settings) {
            setTechData({
                techName: settings.techName,
                techEmail: settings.techEmail,
                techPhone: settings.techPhone
            });
        }
    }, [settings]);

    const downloadFile = (data: any, filename: string) => {
        const jsonString = JSON.stringify(data, null, 2);
        const blob = new Blob([jsonString], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const handleBackup = async (type: 'clients' | 'orders' | 'inventory' | 'full') => {
        setLoading(type);
        setMessage(null);

        try {
            if (type === 'clients') {
                const { data, error } = await supabase.from('clients').select('*');
                if (error) throw error;
                downloadFile(data, `backup_clientes_${new Date().toISOString().split('T')[0]}.json`);
                setMessage({ type: 'success', text: `Backup de ${data.length} clientes realizado com sucesso!` });
            }
            else if (type === 'orders') {
                const { data, error } = await supabase.from('service_orders').select('*');
                if (error) throw error;
                downloadFile(data, `backup_ordens_${new Date().toISOString().split('T')[0]}.json`);
                setMessage({ type: 'success', text: `Backup de ${data.length} ordens de serviço realizado com sucesso!` });
            }
            else if (type === 'inventory') {
                // Fetch from all inventory tables
                const { data: parts, error: err1 } = await supabase.from('parts').select('*');
                const { data: astera, error: err2 } = await supabase.from('astera_parts').select('*');
                const { data: creamsource, error: err3 } = await supabase.from('cream_source_parts').select('*');

                if (err1 || err2 || err3) throw err1 || err2 || err3;

                const allParts = {
                    general: parts || [],
                    astera: astera || [],
                    creamsource: creamsource || []
                };

                downloadFile(allParts, `backup_estoque_${new Date().toISOString().split('T')[0]}.json`);
                const total = (parts?.length || 0) + (astera?.length || 0) + (creamsource?.length || 0);
                setMessage({ type: 'success', text: `Backup de ${total} itens do estoque realizado com sucesso!` });
            }
            else if (type === 'full') {
                // Full Backup
                const { data: clients, error: errClients } = await supabase.from('clients').select('*');
                const { data: orders, error: errOrders } = await supabase.from('service_orders').select('*');
                const { data: parts, error: errParts } = await supabase.from('parts').select('*');
                const { data: astera, error: errAstera } = await supabase.from('astera_parts').select('*');
                const { data: creamsource, error: errCream } = await supabase.from('cream_source_parts').select('*');

                if (errClients || errOrders || errParts || errAstera || errCream) {
                    throw new Error("Erro ao coletar dados para backup completo.");
                }

                const fullBackup = {
                    timestamp: new Date().toISOString(),
                    clients: clients || [],
                    service_orders: orders || [],
                    inventory: {
                        general: parts || [],
                        astera: astera || [],
                        creamsource: creamsource || []
                    }
                };

                downloadFile(fullBackup, `backup_completo_mci_${new Date().toISOString().split('T')[0]}.json`);
                setMessage({ type: 'success', text: 'Backup completo do sistema realizado com sucesso!' });
            }

        } catch (error: any) {
            console.error('Backup error:', error);
            setMessage({ type: 'error', text: `Erro ao realizar backup: ${error.message || 'Erro desconhecido'}` });
        } finally {
            setLoading(null);
        }
    };

    const handleMigrateParts = async () => {
        setLoading('migration');
        setMessage(null);
        try {
            // 1. Fetch Astera Parts
            const { data: astera, error: err1 } = await supabase.from('astera_parts').select('*');
            if (err1) throw err1;

            // 2. Fetch Cream Source Parts
            const { data: creamsource, error: err2 } = await supabase.from('cream_source_parts').select('*');
            if (err2) throw err2;

            let successCount = 0;
            let failCount = 0;
            setFirstError(null);

            // 3. Migrate Astera
            if (astera && astera.length > 0) {
                for (const p of astera) {
                    try {
                        const partData: any = {
                            name: p.name,
                            code: p.code,
                            category: p.category || 'Astera',
                            quantity: p.quantity,
                            min_stock: p.min_stock,
                            price: p.price,
                            location: p.location,
                            image_url: p.image_url
                        };

                        // Check if part already exists in 'parts' table by CODE
                        const { data: existing } = await supabase.from('parts').select('id').eq('code', p.code).maybeSingle();

                        let result;
                        if (existing) {
                            // Update existing part in 'parts' table
                            result = await supabase.from('parts').update({
                                ...partData,
                                manufacturer: 'Astera',
                                units_per_package: p.units_per_package || 1
                            }).eq('id', existing.id);

                            // Fallback if update fails due to missing columns
                            if (result.error && (
                                result.error.message.includes('column "manufacturer" does not exist') ||
                                result.error.message.includes("Could not find the 'manufacturer' column")
                            )) {
                                result = await supabase.from('parts').update(partData).eq('id', existing.id);
                            }
                        } else {
                            // Insert as new part in 'parts' table
                            result = await supabase.from('parts').insert({
                                id: p.id,
                                ...partData,
                                manufacturer: 'Astera',
                                units_per_package: p.units_per_package || 1
                            });

                            // Fallback if insert fails due to missing columns
                            if (result.error && (
                                result.error.message.includes('column "manufacturer" does not exist') ||
                                result.error.message.includes("Could not find the 'manufacturer' column")
                            )) {
                                result = await supabase.from('parts').insert({ id: p.id, ...partData });
                            }
                        }

                        if (result.error) {
                            console.error('Error migrating astera:', p.name, result.error);
                            if (!firstError) setFirstError(`Astera (${p.code}): ${result.error.message}`);
                            failCount++;
                        } else {
                            successCount++;
                        }
                    } catch (err: any) {
                        console.error('Unexpected error in astera loop:', err);
                        if (!firstError) setFirstError(err.message || String(err));
                        failCount++;
                    }
                }
            }

            // 4. Migrate Cream Source
            if (creamsource && creamsource.length > 0) {
                for (const p of creamsource) {
                    try {
                        const partData: any = {
                            name: p.name,
                            code: p.code,
                            category: p.category || 'Cream Source',
                            quantity: p.quantity,
                            min_stock: p.min_stock,
                            price: p.price,
                            location: p.location,
                            image_url: p.image_url
                        };

                        const { data: existing } = await supabase.from('parts').select('id').eq('code', p.code).maybeSingle();

                        let result;
                        if (existing) {
                            result = await supabase.from('parts').update({
                                ...partData,
                                manufacturer: 'Cream Source',
                                units_per_package: p.units_per_package || 1
                            }).eq('id', existing.id);

                            if (result.error && (
                                result.error.message.includes('column "manufacturer" does not exist') ||
                                result.error.message.includes("Could not find the 'manufacturer' column")
                            )) {
                                result = await supabase.from('parts').update(partData).eq('id', existing.id);
                            }
                        } else {
                            result = await supabase.from('parts').insert({
                                id: p.id,
                                ...partData,
                                manufacturer: 'Cream Source',
                                units_per_package: p.units_per_package || 1
                            });

                            if (result.error && (
                                result.error.message.includes('column "manufacturer" does not exist') ||
                                result.error.message.includes("Could not find the 'manufacturer' column")
                            )) {
                                result = await supabase.from('parts').insert({ id: p.id, ...partData });
                            }
                        }

                        if (result.error) {
                            console.error('Error migrating cream:', p.name, result.error);
                            if (!firstError) setFirstError(`Cream (${p.code}): ${result.error.message}`);
                            failCount++;
                        } else {
                            successCount++;
                        }
                    } catch (err: any) {
                        console.error('Unexpected error in cream loop:', err);
                        if (!firstError) setFirstError(err.message || String(err));
                        failCount++;
                    }
                }
            }

            // 5. Update Legacy Parts to Aputure
            await supabase.from('parts').update({ manufacturer: 'Aputure' }).is('manufacturer', null);

            if (failCount === 0) {
                setMessage({ type: 'success', text: `Migração concluída! ${successCount} peças movidas com sucesso para a tabela unificada.` });
            } else {
                setMessage({ type: 'success', text: `Migração finalizada com alertas: ${successCount} peças movidas, ${failCount} falhas. Verifique o console para detalhes.` });
            }

        } catch (error: any) {
            console.error('Migration error:', error);
            setMessage({ type: 'error', text: `Erro na migração: ${error.message}` });
        } finally {
            setLoading(null);
        }
    };

    const handleSaveSettings = async () => {
        setLoading('settings');
        setMessage(null);
        try {
            await updateSettings(techData);
            setMessage({ type: 'success', text: 'Configurações do técnico atualizadas com sucesso!' });
        } catch (error: any) {
            setMessage({ type: 'error', text: 'Erro ao salvar configurações: ' + error.message });
        } finally {
            setLoading(null);
        }
    };

    return (
        <div>
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-ink">Manutenção e Segurança</h1>
                    <p className="text-muted">Gerencie backups e segurança dos dados do sistema</p>
                </div>
            </div>

            <StorageUsageCard />
            <BillingConnectionCard />

            {message && (
                <div className={`mb-6 p-4 rounded-lg flex flex-col gap-2 ${message.type === 'success' ? 'bg-brand-50 text-brand-700 border border-brand-200' :
                    message.type === 'informative' ? 'bg-brand-50 text-brand-700 border border-brand-200' :
                        'bg-red-50 text-red-700 border border-red-200'
                    }`}>
                    <div className="flex items-center gap-3">
                        {message.type === 'success' ? <CheckCircle size={20} /> : <AlertTriangle size={20} />}
                        <p className="font-bold">{message.text}</p>
                    </div>
                    {firstError && (
                        <div className="mt-2 text-sm bg-white/50 p-2 rounded border border-current/20 font-mono">
                            <p className="font-bold uppercase text-[10px] opacity-70">Detalhe do Erro:</p>
                            <p>{firstError}</p>
                        </div>
                    )}
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Backup Card */}
                <div className="bg-surface rounded-xl shadow-sm border border-line p-6">
                    <div className="flex items-center gap-3 mb-6">
                        <div className="p-3 bg-brand-50 text-brand-700 rounded-lg">
                            <Database size={24} />
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-ink">Backup de Dados</h2>
                            <p className="text-sm text-muted">Exportar dados para segurança</p>
                        </div>
                    </div>

                    <div className="space-y-4">
                        <button
                            onClick={() => handleBackup('clients')}
                            disabled={loading !== null}
                            className="w-full flex items-center justify-between p-4 border border-line rounded-lg hover:border-brand-400 hover:bg-brand-50 transition-all group"
                        >
                            <div className="flex items-center gap-3">
                                <Users size={20} className="text-muted group-hover:text-brand-700" />
                                <div className="text-left">
                                    <p className="font-semibold text-ink-2 group-hover:text-brand-700">Clientes</p>
                                    <p className="text-xs text-muted">Exportar cadastro de clientes</p>
                                </div>
                            </div>
                            {loading === 'clients' ? <Loader2 className="animate-spin text-brand-700" /> : <Download size={18} className="text-muted group-hover:text-brand-700" />}
                        </button>

                        <button
                            onClick={() => handleBackup('orders')}
                            disabled={loading !== null}
                            className="w-full flex items-center justify-between p-4 border border-line rounded-lg hover:border-brand-400 hover:bg-brand-50 transition-all group"
                        >
                            <div className="flex items-center gap-3">
                                <Wrench size={20} className="text-muted group-hover:text-brand-700" />
                                <div className="text-left">
                                    <p className="font-semibold text-ink-2 group-hover:text-brand-700">Ordens de Serviço</p>
                                    <p className="text-xs text-muted">Exportar histórico de serviços</p>
                                </div>
                            </div>
                            {loading === 'orders' ? <Loader2 className="animate-spin text-brand-700" /> : <Download size={18} className="text-muted group-hover:text-brand-700" />}
                        </button>

                        <button
                            onClick={() => handleBackup('inventory')}
                            disabled={loading !== null}
                            className="w-full flex items-center justify-between p-4 border border-line rounded-lg hover:border-brand-400 hover:bg-brand-50 transition-all group"
                        >
                            <div className="flex items-center gap-3">
                                <Package size={20} className="text-muted group-hover:text-brand-700" />
                                <div className="text-left">
                                    <p className="font-semibold text-ink-2 group-hover:text-brand-700">Estoque</p>
                                    <p className="text-xs text-muted">Exportar todos os produtos</p>
                                </div>
                            </div>
                            {loading === 'inventory' ? <Loader2 className="animate-spin text-brand-700" /> : <Download size={18} className="text-muted group-hover:text-brand-700" />}
                        </button>

                        <div className="pt-4 border-t border-line">
                            <button
                                onClick={() => handleBackup('full')}
                                disabled={loading !== null}
                                className="w-full flex items-center justify-center gap-2 p-3 bg-slate-800 text-white rounded-lg hover:bg-slate-900 transition-colors disabled:opacity-50"
                            >
                                {loading === 'full' ? <Loader2 className="animate-spin" size={18} /> : <Server size={18} />}
                                Fazer Backup Completo do Sistema
                            </button>
                        </div>
                    </div>
                </div>

                {/* Database Tools Card */}
                <div className="bg-surface rounded-xl shadow-sm border border-line p-6">
                    <div className="flex items-center gap-3 mb-6">
                        <div className="p-3 bg-amber-50 text-amber-700 rounded-lg">
                            <Wrench size={24} />
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-ink">Ferramentas de Banco de Dados</h2>
                            <p className="text-sm text-muted">Correções e manutenção estrutural</p>
                        </div>
                    </div>

                    <div className="space-y-4">
                        <button
                            onClick={handleMigrateParts}
                            disabled={loading !== null}
                            className="w-full flex items-center justify-between p-4 border border-line rounded-lg hover:border-amber-400 hover:bg-amber-50 transition-all group"
                        >
                            <div className="flex items-center gap-3">
                                <Database size={20} className="text-muted group-hover:text-amber-700" />
                                <div className="text-left">
                                    <p className="font-semibold text-ink-2 group-hover:text-amber-700">Unificar Tabelas de Peças</p>
                                    <p className="text-xs text-muted">Corrigir erro de peças Astera/Cream não aparecendo</p>
                                </div>
                            </div>
                            {loading === 'migration' ? <Loader2 className="animate-spin text-amber-700" /> : <CheckCircle size={18} className="text-muted group-hover:text-amber-700" />}
                        </button>
                    </div>
                </div>

                {/* Info Card */}
            </div>

            {/* Technician Settings Card */}
            <div className="bg-surface rounded-xl shadow-sm border border-line p-6 md:col-span-2">
                <div className="flex items-center gap-3 mb-6">
                    <div className="p-3 bg-brand-50 text-brand-700 rounded-lg">
                        <Users size={24} />
                    </div>
                    <div>
                        <h2 className="text-lg font-bold text-ink">Dados do Técnico (Rastreamento)</h2>
                        <p className="text-sm text-muted">Estas informações aparecerão no link de rastreio para o cliente</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div>
                        <label className="block text-sm font-bold text-ink-2 mb-2">Nome do Técnico</label>
                        <input
                            type="text"
                            className="w-full p-3 bg-surface-2 border rounded-lg outline-none focus:ring-2 focus:ring-brand-500/20"
                            value={techData.techName}
                            onChange={(e) => setTechData({ ...techData, techName: e.target.value })}
                            placeholder="Ex: Técnico Responsável"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-ink-2 mb-2">E-mail de Contato</label>
                        <input
                            type="email"
                            className="w-full p-3 bg-surface-2 border rounded-lg outline-none focus:ring-2 focus:ring-brand-500/20"
                            value={techData.techEmail}
                            onChange={(e) => setTechData({ ...techData, techEmail: e.target.value })}
                            placeholder="os@mcistore.com.br"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-ink-2 mb-2">WhatsApp (DDI+DDD+Número)</label>
                        <input
                            type="text"
                            className="w-full p-3 bg-surface-2 border rounded-lg outline-none focus:ring-2 focus:ring-brand-500/20"
                            value={techData.techPhone}
                            onChange={(e) => setTechData({ ...techData, techPhone: e.target.value })}
                            placeholder="5511999999999"
                        />
                    </div>
                </div>

                <div className="mt-6 pt-6 border-t flex justify-end">
                    <button
                        onClick={handleSaveSettings}
                        disabled={loading === 'settings'}
                        className="bg-brand-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-brand-700 transition-all shadow-lg shadow-brand-600/20 flex items-center gap-2"
                    >
                        {loading === 'settings' ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle size={20} />}
                        Salvar Configurações
                    </button>
                </div>
            </div>
        </div>
    );
};

export default Maintenance;
