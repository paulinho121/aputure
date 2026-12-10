import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { Search, Plus, AlertCircle, Filter, Package, Settings, Database, LayoutGrid, List as ListIcon, Edit2, Trash2, CheckSquare, Square, X, History, ClipboardList, PackagePlus, SlidersHorizontal } from 'lucide-react';
import { Part } from '../types';
import InventoryMaintenance from '../components/inventory/InventoryMaintenance';
import { toast, confirmAction, ModalShell } from '../components/ui';
import { brl } from '../lib/money';
import { can } from '../lib/permissions';
import { availabilityOf, reservedByPart, type StockLevel } from '../lib/stock';
import { StockMovementsModal } from '../components/inventory/StockMovementsModal';
import { StockCountModal } from '../components/inventory/StockCountModal';
import { AdjustStockModal } from '../components/inventory/AdjustStockModal';
import { formatNcm, ncmError, normalizeNcm } from '../lib/ncm';

const LEVEL_TEXT: Record<StockLevel, string> = { ok: 'text-ink-2', low: 'text-amber-700', short: 'text-red-600', out: 'text-red-600' };
const LEVEL_LABEL: Record<StockLevel, string> = { ok: '', low: 'Estoque baixo', short: 'Reservas passam do saldo', out: 'Sem estoque' };

type BulkEditState = {
  applyCategory: boolean; category: string;
  applyLocation: boolean; location: string;
  applyBrand: boolean; brandId: string;
  applyMinStock: boolean; minStock: number;
  applyPrice: boolean; priceMode: 'fixed' | 'percent'; priceValue: number;
};

const emptyBulkEdit: BulkEditState = {
  applyCategory: false, category: '',
  applyLocation: false, location: '',
  applyBrand: false, brandId: '',
  applyMinStock: false, minStock: 0,
  applyPrice: false, priceMode: 'fixed', priceValue: 0,
};

const Inventory = () => {
  const { user, parts, orders, purchaseOrders, addPart, updatePart, deletePart, bulkDeleteParts, bulkUpdateParts, refreshParts, brands, addBrand, adjustStock } = useApp();
  const [activeTab, setActiveTab] = useState<'list' | 'maintenance'>('list');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [manufacturerFilter, setManufacturerFilter] = useState<string>('all'); // Add filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<Partial<Part>>({
    name: '', code: '', category: '', quantity: 0, minStock: 0, price: 0, location: '', imageUrl: ''
  });

  const canDelete = can(user, 'delete');
  const canCount = can(user, 'inventory.adjust');
  const canReceive = can(user, 'stock.receive');
  const [adjustPart, setAdjustPart] = useState<Part | null>(null);
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [movementsPart, setMovementsPart] = useState<Part | null>(null);
  const [showCount, setShowCount] = useState(false);
  // Reservas: peças já escolhidas em orçamentos/vendas abertos que ainda não baixaram do estoque.
  const reserved = useMemo(() => reservedByPart(orders, purchaseOrders), [orders, purchaseOrders]);
  const alertCount = useMemo(() => parts.filter((p) => availabilityOf(p, reserved).level !== 'ok').length, [parts, reserved]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkEdit, setBulkEdit] = useState<BulkEditState>(emptyBulkEdit);
  const [bulkSaving, setBulkSaving] = useState(false);

  const filteredParts = parts.filter(p => {
    const search = searchTerm.toLowerCase();
    const name = p.name?.toLowerCase() || '';
    const code = p.code?.toLowerCase() || '';
    const sku = p.skuManufacturer?.toLowerCase() || '';
    const ncmDigits = normalizeNcm(searchTerm);
    const matchesSearch = name.includes(search) || code.includes(search) || sku.includes(search)
      || (ncmDigits.length >= 4 && (p.ncm || '').startsWith(ncmDigits));
    if (alertsOnly && availabilityOf(p, reserved).level === 'ok') return false;

    if (manufacturerFilter === 'all') return matchesSearch;
    return matchesSearch && p.manufacturer === manufacturerFilter;
  });

  const allFilteredSelected = filteredParts.length > 0 && filteredParts.every(p => selectedIds.has(p.id));

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(prev => {
      if (allFilteredSelected) {
        const next = new Set(prev);
        filteredParts.forEach(p => next.delete(p.id));
        return next;
      }
      const next = new Set(prev);
      filteredParts.forEach(p => next.add(p.id));
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!(await confirmAction({ message: `Excluir ${selectedIds.size} peça(s) definitivamente? Essa ação não pode ser desfeita.`, danger: true, confirmLabel: 'Excluir' }))) return;
    await bulkDeleteParts(Array.from(selectedIds));
    clearSelection();
  };

  const openBulkEdit = () => {
    setBulkEdit(emptyBulkEdit);
    setShowBulkEditModal(true);
  };

  const handleBulkEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedParts = parts.filter(p => selectedIds.has(p.id));
    const selectedBrand = bulkEdit.applyBrand ? brands.find(b => b.id === bulkEdit.brandId) : undefined;

    const updates = selectedParts.map(part => {
      const changes: Partial<Part> = {};
      if (bulkEdit.applyCategory) changes.category = bulkEdit.category;
      if (bulkEdit.applyLocation) changes.location = bulkEdit.location;
      if (bulkEdit.applyBrand) {
        changes.brandId = bulkEdit.brandId;
        changes.manufacturer = selectedBrand?.name;
      }
      if (bulkEdit.applyMinStock) changes.minStock = bulkEdit.minStock;
      if (bulkEdit.applyPrice) {
        changes.price = bulkEdit.priceMode === 'fixed'
          ? bulkEdit.priceValue
          : Math.max(0, Number((part.price * (1 + bulkEdit.priceValue / 100)).toFixed(2)));
      }
      return { id: part.id, changes };
    }).filter(u => Object.keys(u.changes).length > 0);

    if (updates.length === 0) {
      toast.error('Selecione ao menos um campo para alterar.');
      return;
    }

    setBulkSaving(true);
    try {
      await bulkUpdateParts(updates);
      setShowBulkEditModal(false);
      clearSelection();
    } finally {
      setBulkSaving(false);
    }
  };

  const handleOpenAdd = () => {
    setIsEditing(false);
    setFormData({
      name: '',
      code: '',
      skuManufacturer: '',
      ncm: '',
      category: '',
      quantity: 0,
      minStock: 0,
      price: 0,
      location: '',
      imageUrl: 'https://picsum.photos/200',
      manufacturer: 'Aputure',
      unitsPerPackage: 1
    });
    setShowModal(true);
  };

  const handleOpenEdit = (part: Part) => {
    setIsEditing(true);
    setFormData({ ...part, skuManufacturer: part.skuManufacturer ?? '', ncm: formatNcm(part.ncm) });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.code?.trim()) return;
    const ncmProblem = ncmError(formData.ncm);
    if (ncmProblem) { toast.error(ncmProblem); return; }

    const clean = { ...formData, code: formData.code.trim(), skuManufacturer: formData.skuManufacturer?.trim() || undefined, ncm: normalizeNcm(formData.ncm) || undefined } as Part;
    const sameSku = parts.find((p) => p.id !== clean.id && p.code.trim().toLowerCase() === clean.code.toLowerCase());
    if (sameSku) { toast.error(`O SKU interno "${clean.code}" já é da peça "${sameSku.name}".`); return; }

    const ok = isEditing && clean.id
      ? await updatePart(clean)
      : await addPart({ ...clean, id: crypto.randomUUID(), imageUrl: clean.imageUrl || 'https://picsum.photos/200' });
    if (ok) setShowModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Estoque de Peças</h1>
          <p className="text-muted text-sm">Gerenciamento de componentes Aputure e Astera</p>
        </div>

        <div className="flex bg-surface p-1 rounded-lg border border-line shadow-sm w-full md:w-auto">
          <button
            onClick={() => setActiveTab('list')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors flex-1 md:flex-initial ${activeTab === 'list'
              ? 'bg-brand-50 text-brand-700'
              : 'text-ink-2 hover:text-ink hover:bg-surface-2'
              }`}
          >
            <Package size={18} />
            <span className="hidden sm:inline">Consulta</span>
          </button>
          <button
            onClick={() => setActiveTab('maintenance')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors flex-1 md:flex-initial ${activeTab === 'maintenance'
              ? 'bg-brand-50 text-brand-700'
              : 'text-ink-2 hover:text-ink hover:bg-surface-2'
              }`}
          >
            <Settings size={18} />
            <span className="hidden sm:inline">Manutenção</span>
          </button>
        </div>
      </div>

      {activeTab === 'list' ? (
        <>
          <div className="flex flex-col gap-4">
            {/* Brand Filter Buttons */}
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setManufacturerFilter('all')}
                className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-bold border transition-all ${manufacturerFilter === 'all'
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-surface text-ink-2 border-line hover:bg-surface-2'
                  }`}
              >
                Todos
              </button>
              {brands.map(brand => (
                <button
                  key={brand.id}
                  onClick={() => setManufacturerFilter(brand.name as any)}
                  className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-bold border transition-all flex items-center gap-1 sm:gap-2 justify-center ${manufacturerFilter === brand.name
                    ? 'bg-brand-600 text-white border-brand-600'
                    : 'bg-surface text-ink-2 border-line hover:bg-surface-2'
                    }`}
                >
                  {brand.logoUrl && <img src={brand.logoUrl} alt={brand.name} className="w-4 h-4 sm:w-5 sm:h-5 object-contain" />}
                  <span>{brand.name}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              {/* View Toggles */}
              <div className="flex bg-surface p-1 rounded-lg border border-line shadow-sm w-fit">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-2 rounded-md transition-colors ${viewMode === 'grid' ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink-2'}`}
                  title="Visualização em Grade"
                >
                  <LayoutGrid size={20} />
                </button>
                <button
                  onClick={() => setViewMode('list')}
                  className={`p-2 rounded-md transition-colors ${viewMode === 'list' ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink-2'}`}
                  title="Visualização em Lista"
                >
                  <ListIcon size={20} />
                </button>
              </div>

              <button
                onClick={handleOpenAdd}
                className="bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors shadow-sm w-full sm:w-auto"
              >
                <Plus size={18} />
                Nova Peça
              </button>

              {canReceive && (
                <Link
                  to="/receiving"
                  className="bg-surface hover:bg-surface-2 text-ink-2 px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors border border-line-strong w-full sm:w-auto"
                >
                  <PackagePlus size={18} />
                  Receber mercadoria
                </Link>
              )}

              <button
                onClick={() => {
                  const name = prompt('Nome da nova marca:');
                  if (name) addBrand(name);
                }}
                className="bg-surface-2 hover:bg-line text-ink-2 px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors border border-line w-full sm:w-auto"
              >
                <Database size={18} />
                Cadastrar Marca
              </button>
            </div>
          </div>

          {/* Filters */}
          <div className="bg-surface p-4 rounded-xl shadow-sm border border-line flex flex-col md:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={18} />
              <input
                type="text"
                placeholder="Buscar por nome, SKU interno, SKU do fabricante ou NCM..."
                className="w-full pl-10 pr-4 py-2 border border-line rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <button
              type="button" aria-pressed={alertsOnly} onClick={() => setAlertsOnly(!alertsOnly)}
              className={`flex items-center gap-2 px-4 py-2 border rounded-lg whitespace-nowrap ${alertsOnly ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' : 'border-line text-ink-2 hover:bg-surface-2'}`}
            >
              <AlertCircle size={18} />
              <span>Só alertas ({alertCount})</span>
            </button>
            {canCount && <button
              type="button" onClick={() => setShowCount(true)}
              className="flex items-center gap-2 px-4 py-2 border border-line rounded-lg text-ink-2 hover:bg-surface-2 whitespace-nowrap"
            >
              <ClipboardList size={18} />
              <span>Contagem</span>
            </button>}
            <label className="flex items-center gap-2 px-4 py-2 border border-line rounded-lg text-ink-2 hover:bg-surface-2 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                className="w-4 h-4 rounded accent-brand-600"
                checked={allFilteredSelected}
                onChange={toggleSelectAll}
                disabled={filteredParts.length === 0}
              />
              <span className="text-sm">Selecionar todos ({filteredParts.length})</span>
            </label>
          </div>

          {/* Bulk actions bar */}
          {selectedIds.size > 0 && (
            <div className="bg-brand-50 border border-brand-200 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3 sticky top-2 z-10 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold text-brand-800">
                <CheckSquare size={18} />
                {selectedIds.size} peça(s) selecionada(s)
              </div>
              <div className="flex gap-2 w-full sm:w-auto">
                <button
                  onClick={clearSelection}
                  className="flex items-center gap-1 px-3 py-2 text-sm text-ink-2 hover:bg-surface rounded-lg transition-colors"
                >
                  <X size={14} /> Limpar
                </button>
                <button
                  onClick={openBulkEdit}
                  className="flex items-center gap-1 px-3 py-2 text-sm bg-surface border border-brand-300 text-brand-700 hover:bg-brand-100 rounded-lg font-medium transition-colors flex-1 sm:flex-initial justify-center"
                >
                  <Edit2 size={14} /> Editar em massa
                </button>
                {canDelete && (
                <button
                  onClick={handleBulkDelete}
                  className="flex items-center gap-1 px-3 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors flex-1 sm:flex-initial justify-center"
                >
                  <Trash2 size={14} /> Excluir selecionados
                </button>
                )}
              </div>
            </div>
          )}

          {/* Content */}
          {viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              {filteredParts.map(part => (
                <div key={part.id} className={`bg-surface rounded-xl shadow-sm border overflow-hidden hover:shadow-md transition-shadow group relative ${selectedIds.has(part.id) ? 'border-brand-400 ring-2 ring-brand-200' : 'border-line'}`}>
                  <button
                    onClick={() => toggleSelect(part.id)}
                    className="absolute top-3 left-3 z-10 bg-white/90 rounded-md p-0.5 shadow-sm"
                    title="Selecionar"
                  >
                    {selectedIds.has(part.id) ? <CheckSquare size={20} className="text-brand-700" /> : <Square size={20} className="text-muted" />}
                  </button>
                  <div className="flex p-4 gap-4">
                    <img src={part.imageUrl} alt={part.name} className="w-20 h-20 object-cover rounded-lg bg-surface-2" />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start">
                        <h3 className="font-bold text-ink truncate">{part.name}</h3>
                        {availabilityOf(part, reserved).level !== 'ok' && (
                          <div className={LEVEL_TEXT[availabilityOf(part, reserved).level]} title={LEVEL_LABEL[availabilityOf(part, reserved).level]}>
                            <AlertCircle size={18} />
                          </div>
                        )}
                      </div>
                      <p className="text-xs font-mono text-muted">{part.code}</p>
                      <p className="mb-2 text-[11px] text-muted">
                        {part.skuManufacturer && <>Fab. <span className="font-mono">{part.skuManufacturer}</span></>}
                        {part.skuManufacturer && part.ncm && ' · '}
                        {part.ncm && <>NCM {formatNcm(part.ncm)}</>}
                      </p>
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-sm text-ink-2 bg-surface-2 px-2 py-1 rounded-md">
                          Loc: {part.location}
                        </span>
                        <div className="text-right">
                          <p className="text-xs text-muted">Qtd</p>
                          <p className={`font-bold ${availabilityOf(part, reserved).level === 'ok' ? 'text-ink' : LEVEL_TEXT[availabilityOf(part, reserved).level]}`}>
                            {part.quantity} un
                          </p>
                          {availabilityOf(part, reserved).reserved > 0 && (
                            <p className="text-[11px] text-muted">{availabilityOf(part, reserved).reserved} reservada(s)</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="bg-surface-2 px-4 py-2 border-t border-line flex justify-between items-center">
                    <span className="text-sm font-medium text-ink-2">{brl(part.price)}</span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setMovementsPart(part)}
                        className="text-xs text-muted hover:text-brand-700 font-medium flex items-center gap-1 transition-colors"
                      >
                        <History size={12} /> Extrato
                      </button>
                      <button
                        onClick={() => handleOpenEdit(part)}
                        className="text-xs text-muted hover:text-brand-700 font-medium flex items-center gap-1 transition-colors"
                      >
                        <Edit2 size={12} /> Editar
                      </button>
                      {canDelete && (
                      <button
                        onClick={async () => { if (await confirmAction({ message: 'Excluir esta peça definitivamente?', danger: true, confirmLabel: 'Excluir' })) deletePart(part.id) }}
                        className="text-xs text-red-400 hover:text-red-600 font-medium flex items-center gap-1 transition-colors"
                      >
                        <Trash2 size={12} /> Excluir
                      </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-surface rounded-xl shadow-sm border border-line overflow-x-auto">
              <table className="w-full text-left min-w-[980px]">
                <thead className="bg-surface-2 text-muted text-xs uppercase font-semibold">
                  <tr>
                    <th className="px-4 md:px-6 py-3 w-10">
                      <input
                        type="checkbox"
                        className="w-4 h-4 rounded accent-brand-600"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAll}
                        disabled={filteredParts.length === 0}
                      />
                    </th>
                    <th className="px-4 md:px-6 py-3">Peça</th>
                    <th className="px-4 md:px-6 py-3">SKU interno</th>
                    <th className="px-4 md:px-6 py-3">SKU fabricante</th>
                    <th className="px-4 md:px-6 py-3">NCM</th>
                    <th className="px-4 md:px-6 py-3">Localização</th>
                    <th className="px-4 md:px-6 py-3 text-right">Preço</th>
                    <th className="px-4 md:px-6 py-3 text-right">Qtd</th>
                    <th className="px-4 md:px-6 py-3 text-center">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredParts.map(part => (
                    <tr key={part.id} className={`hover:bg-surface-2 transition-colors ${selectedIds.has(part.id) ? 'bg-brand-50/60' : ''}`}>
                      <td className="px-4 md:px-6 py-4">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-brand-600"
                          checked={selectedIds.has(part.id)}
                          onChange={() => toggleSelect(part.id)}
                        />
                      </td>
                      <td className="px-4 md:px-6 py-4">
                        <div className="flex items-center gap-3">
                          <img src={part.imageUrl} alt="" className="w-8 h-8 rounded object-cover bg-line" />
                          <span className="font-medium text-ink min-w-[10rem]">{part.name}</span>
                        </div>
                      </td>
                      <td className="px-4 md:px-6 py-4 text-sm font-mono text-ink-2 whitespace-nowrap">{part.code}</td>
                      <td className="px-4 md:px-6 py-4 text-sm font-mono text-ink-2 whitespace-nowrap">{part.skuManufacturer || <span className="text-muted">—</span>}</td>
                      <td className="px-4 md:px-6 py-4 text-sm font-mono text-ink-2 whitespace-nowrap">{part.ncm ? formatNcm(part.ncm) : <span className="text-muted">—</span>}</td>
                      <td className="px-4 md:px-6 py-4 text-sm text-ink-2">{part.location}</td>
                      <td className="px-4 md:px-6 py-4 text-sm text-ink-2 text-right">{brl(part.price)}</td>
                      <td className={`px-4 md:px-6 py-4 text-sm font-bold text-right ${LEVEL_TEXT[availabilityOf(part, reserved).level]}`}>
                        {part.quantity}
                        {availabilityOf(part, reserved).reserved > 0 && (
                          <span className="block text-[11px] font-normal text-muted" title="Peças já escolhidas em orçamentos/vendas abertos">
                            {availabilityOf(part, reserved).reserved} reservada(s) · disp. {availabilityOf(part, reserved).available}
                          </span>
                        )}
                        {availabilityOf(part, reserved).level !== 'ok' && (
                          <span className="block text-[11px] font-semibold">{LEVEL_LABEL[availabilityOf(part, reserved).level]}</span>
                        )}
                      </td>
                      <td className="px-4 md:px-6 py-4 text-center">
                        <button
                          onClick={() => setMovementsPart(part)}
                          className="p-1 text-muted hover:text-brand-700 hover:bg-brand-50 rounded transition-colors"
                          title="Extrato de movimentações" aria-label={`Extrato de ${part.name}`}
                        >
                          <History size={16} />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(part)}
                          className="p-1 text-muted hover:text-brand-700 hover:bg-brand-50 rounded transition-colors"
                          title="Editar"
                        >
                          <Edit2 size={16} />
                        </button>
                        {canDelete && (
                        <button
                          onClick={async () => { if (await confirmAction({ message: 'Excluir esta peça definitivamente?', danger: true, confirmLabel: 'Excluir' })) deletePart(part.id) }}
                          className="p-1 text-muted hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                          title="Excluir"
                        >
                          <Trash2 size={16} />
                        </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <InventoryMaintenance onUpdate={refreshParts} />
      )}

      <AdjustStockModal part={adjustPart} onClose={() => setAdjustPart(null)} onSave={adjustStock} />
      <StockMovementsModal part={movementsPart} onClose={() => setMovementsPart(null)} />
      <StockCountModal open={showCount} onClose={() => setShowCount(false)} parts={filteredParts} onApplied={refreshParts} />

      {showModal && (
        <ModalShell onClose={() => setShowModal(false)}>
          <div className="bg-surface rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold mb-4">{isEditing ? 'Editar Peça' : 'Adicionar Nova Peça'}</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-ink-2 mb-1">Nome da Peça</label>
                  <input required type="text" className="w-full p-2 border rounded-lg" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="part-sku" className="block text-sm font-medium text-ink-2 mb-1">SKU interno <span className="text-red-600" aria-hidden>*</span></label>
                  <input id="part-sku" required type="text" className="w-full p-2 border rounded-lg font-mono" value={formData.code} onChange={e => setFormData({ ...formData, code: e.target.value })} />
                  <p className="mt-1 text-xs text-muted">Código da casa — não repete.</p>
                </div>
                <div>
                  <label htmlFor="part-sku-fab" className="block text-sm font-medium text-ink-2 mb-1">SKU do fabricante</label>
                  <input id="part-sku-fab" type="text" className="w-full p-2 border rounded-lg font-mono" value={formData.skuManufacturer ?? ''} onChange={e => setFormData({ ...formData, skuManufacturer: e.target.value })} />
                  <p className="mt-1 text-xs text-muted">Como a Aputure/Astera chama a peça.</p>
                </div>
                <div>
                  <label htmlFor="part-ncm" className="block text-sm font-medium text-ink-2 mb-1">NCM</label>
                  <input
                    id="part-ncm" type="text" inputMode="numeric" placeholder="0000.00.00" maxLength={10}
                    aria-invalid={!!ncmError(formData.ncm)} aria-describedby="part-ncm-note"
                    className={`w-full p-2 border rounded-lg font-mono ${ncmError(formData.ncm) ? 'border-red-500' : ''}`}
                    value={formData.ncm ?? ''} onChange={e => setFormData({ ...formData, ncm: formatNcm(e.target.value) })}
                  />
                  <p id="part-ncm-note" className={`mt-1 text-xs ${ncmError(formData.ncm) ? 'text-red-600' : 'text-muted'}`}>{ncmError(formData.ncm) || '8 dígitos, usado na nota fiscal.'}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-2 mb-1">Categoria</label>
                  <input type="text" className="w-full p-2 border rounded-lg" value={formData.category} onChange={e => setFormData({ ...formData, category: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-2 mb-1">Fabricante</label>
                  <select
                    className="w-full p-2 border rounded-lg"
                    value={formData.brandId || ''}
                    onChange={e => {
                      const brand = brands.find(b => b.id === e.target.value);
                      setFormData({
                        ...formData,
                        brandId: e.target.value,
                        manufacturer: brand?.name
                      });
                    }}
                  >
                    <option value="">Selecione uma marca</option>
                    {brands.map(brand => (
                      <option key={brand.id} value={brand.id}>{brand.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-2 mb-1">Un. por Pacote</label>
                  <input
                    type="number"
                    min="1"
                    className="w-full p-2 border rounded-lg"
                    value={formData.unitsPerPackage || 1}
                    onChange={e => setFormData({ ...formData, unitsPerPackage: parseInt(e.target.value) })}
                  />
                </div>
                {isEditing ? (
                  <div>
                    <span className="block text-sm font-medium text-ink-2 mb-1">Saldo em estoque</span>
                    <div className="flex items-center gap-2">
                      <span className="flex-1 rounded-lg border border-line bg-surface-2 p-2 font-semibold text-ink" aria-label="Saldo atual">{formData.quantity} un</span>
                      {canCount && (
                        <button
                          type="button"
                          onClick={() => { const p = parts.find((x) => x.id === formData.id); if (p) { setShowModal(false); setAdjustPart(p); } }}
                          className="flex items-center gap-1 rounded-lg border border-line-strong px-3 py-2 text-sm text-ink-2 hover:bg-surface-2"
                        >
                          <SlidersHorizontal size={14} aria-hidden /> Ajustar
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted">O saldo muda por recebimento, uso na OS, venda ou ajuste com motivo.</p>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="part-qty" className="block text-sm font-medium text-ink-2 mb-1">Saldo inicial</label>
                    <input id="part-qty" required type="number" min={0} className="w-full p-2 border rounded-lg" value={formData.quantity} onChange={e => setFormData({ ...formData, quantity: Math.max(0, parseInt(e.target.value) || 0) })} />
                    <p className="mt-1 text-xs text-muted">Para entrada de compra, prefira “Receber mercadoria”.</p>
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-ink-2 mb-1">Estoque Mínimo</label>
                  <input required type="number" className="w-full p-2 border rounded-lg" value={formData.minStock} onChange={e => setFormData({ ...formData, minStock: parseInt(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-2 mb-1">Preço (R$)</label>
                  <input required type="number" step="0.01" className="w-full p-2 border rounded-lg" value={formData.price} onChange={e => setFormData({ ...formData, price: parseFloat(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-2 mb-1">Localização</label>
                  <input type="text" className="w-full p-2 border rounded-lg" value={formData.location} onChange={e => setFormData({ ...formData, location: e.target.value })} />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-ink-2 mb-1">URL da Imagem</label>
                  <input type="text" className="w-full p-2 border rounded-lg" value={formData.imageUrl} onChange={e => setFormData({ ...formData, imageUrl: e.target.value })} />
                  {formData.imageUrl && (
                    <div className="mt-2 text-center">
                      <img src={formData.imageUrl} alt="Preview" className="h-32 object-contain mx-auto rounded border border-line" />
                    </div>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-ink-2 hover:bg-surface-2 rounded-lg">Cancelar</button>
                <button type="submit" className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700">
                  {isEditing ? 'Salvar Alterações' : 'Criar Peça'}
                </button>
              </div>
            </form>
          </div>
        </ModalShell>
      )}

      {showBulkEditModal && (
        <ModalShell onClose={() => setShowBulkEditModal(false)}>
          <div className="bg-surface rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold mb-1">Editar em massa</h2>
            <p className="text-sm text-muted mb-4">
              Alterações serão aplicadas a <strong>{selectedIds.size}</strong> peça(s) selecionada(s). Marque só os campos que quer alterar — os demais permanecem como estão em cada item.
            </p>
            <form onSubmit={handleBulkEditSubmit} className="space-y-4">

              <div className="border border-line rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-ink-2 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-brand-600" checked={bulkEdit.applyCategory} onChange={e => setBulkEdit({ ...bulkEdit, applyCategory: e.target.checked })} />
                  Categoria
                </label>
                <input
                  type="text"
                  disabled={!bulkEdit.applyCategory}
                  className="w-full p-2 border rounded-lg disabled:bg-surface-2 disabled:text-muted"
                  placeholder="Nova categoria"
                  value={bulkEdit.category}
                  onChange={e => setBulkEdit({ ...bulkEdit, category: e.target.value })}
                />
              </div>

              <div className="border border-line rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-ink-2 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-brand-600" checked={bulkEdit.applyLocation} onChange={e => setBulkEdit({ ...bulkEdit, applyLocation: e.target.checked })} />
                  Localização
                </label>
                <input
                  type="text"
                  disabled={!bulkEdit.applyLocation}
                  className="w-full p-2 border rounded-lg disabled:bg-surface-2 disabled:text-muted"
                  placeholder="Nova localização"
                  value={bulkEdit.location}
                  onChange={e => setBulkEdit({ ...bulkEdit, location: e.target.value })}
                />
              </div>

              <div className="border border-line rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-ink-2 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-brand-600" checked={bulkEdit.applyBrand} onChange={e => setBulkEdit({ ...bulkEdit, applyBrand: e.target.checked })} />
                  Marca
                </label>
                <select
                  disabled={!bulkEdit.applyBrand}
                  className="w-full p-2 border rounded-lg disabled:bg-surface-2 disabled:text-muted"
                  value={bulkEdit.brandId}
                  onChange={e => setBulkEdit({ ...bulkEdit, brandId: e.target.value })}
                >
                  <option value="">Selecione uma marca</option>
                  {brands.map(brand => (
                    <option key={brand.id} value={brand.id}>{brand.name}</option>
                  ))}
                </select>
              </div>

              <div className="border border-line rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-ink-2 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-brand-600" checked={bulkEdit.applyMinStock} onChange={e => setBulkEdit({ ...bulkEdit, applyMinStock: e.target.checked })} />
                  Estoque mínimo
                </label>
                <input
                  type="number"
                  disabled={!bulkEdit.applyMinStock}
                  className="w-full p-2 border rounded-lg disabled:bg-surface-2 disabled:text-muted"
                  value={bulkEdit.minStock}
                  onChange={e => setBulkEdit({ ...bulkEdit, minStock: parseInt(e.target.value) || 0 })}
                />
              </div>

              <div className="border border-line rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-ink-2 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-brand-600" checked={bulkEdit.applyPrice} onChange={e => setBulkEdit({ ...bulkEdit, applyPrice: e.target.checked })} />
                  Preço
                </label>
                <div className={`flex gap-2 ${!bulkEdit.applyPrice ? 'opacity-50' : ''}`}>
                  <select
                    disabled={!bulkEdit.applyPrice}
                    className="p-2 border rounded-lg disabled:bg-surface-2"
                    value={bulkEdit.priceMode}
                    onChange={e => setBulkEdit({ ...bulkEdit, priceMode: e.target.value as 'fixed' | 'percent' })}
                  >
                    <option value="fixed">Definir valor (R$)</option>
                    <option value="percent">Ajustar em (%)</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!bulkEdit.applyPrice}
                    className="flex-1 p-2 border rounded-lg disabled:bg-surface-2 disabled:text-muted"
                    placeholder={bulkEdit.priceMode === 'fixed' ? 'Ex: 49.90' : 'Ex: 10 (+10%) ou -10 (-10%)'}
                    value={bulkEdit.priceValue}
                    onChange={e => setBulkEdit({ ...bulkEdit, priceValue: parseFloat(e.target.value) || 0 })}
                  />
                </div>
                {bulkEdit.applyPrice && bulkEdit.priceMode === 'percent' && (
                  <p className="text-xs text-muted mt-1">Cada peça terá seu preço atual ajustado nesse percentual, individualmente.</p>
                )}
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button type="button" onClick={() => setShowBulkEditModal(false)} className="px-4 py-2 text-ink-2 hover:bg-surface-2 rounded-lg">Cancelar</button>
                <button type="submit" disabled={bulkSaving} className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50">
                  {bulkSaving ? 'Salvando...' : `Aplicar a ${selectedIds.size} peça(s)`}
                </button>
              </div>
            </form>
          </div>
        </ModalShell>
      )}
    </div>
  );
};

export default Inventory;