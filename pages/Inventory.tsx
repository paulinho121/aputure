import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { Search, Plus, AlertCircle, Package, Settings, Boxes, PackageX, LayoutGrid, List as ListIcon, Edit2, Trash2, CheckSquare, X, History, ClipboardList, PackagePlus, SlidersHorizontal, Smartphone } from 'lucide-react';
import { Part } from '../types';
import InventoryMaintenance from '../components/inventory/InventoryMaintenance';
import { toast, confirmAction, ModalShell, Badge, Button, IconButton, PageHeader, EmptyState, Stat, type Tone } from '../components/ui';
import { brl } from '../lib/money';
import { can } from '../lib/permissions';
import { availabilityOf, reservedByPart, type StockLevel } from '../lib/stock';
import { StockMovementsModal } from '../components/inventory/StockMovementsModal';
import { StockCountModal } from '../components/inventory/StockCountModal';
import { AdjustStockModal } from '../components/inventory/AdjustStockModal';
import { PartDetailDrawer } from '../components/inventory/PartDetailDrawer';
import { PartThumb, PartPhotoActions } from '../components/inventory/PartPhoto';
import { isRealPhoto } from '../lib/partPhotos';
import { formatNcm, ncmError, normalizeNcm } from '../lib/ncm';
import { LocationSelect } from '../components/inventory/LocationSelect';
import { matchesLocation, sortByLocation } from '../lib/stockLocations';

const LEVEL_TONE: Record<StockLevel, Tone> = { ok: 'success', low: 'warning', short: 'danger', out: 'danger' };
const LEVEL_LABEL: Record<StockLevel, string> = { ok: 'Normal', low: 'Estoque baixo', short: 'Reservas > saldo', out: 'Sem estoque' };

const StockBadge = ({ level }: { level: StockLevel }) => <Badge tone={LEVEL_TONE[level]} dot>{LEVEL_LABEL[level]}</Badge>;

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
  const { user, parts, orders, purchaseOrders, clients, addPart, updatePart, setPartPhoto, clearPartPhoto, deletePart, bulkDeleteParts, bulkUpdateParts, refreshParts, brands, addBrand, adjustStock } = useApp();
  const [activeTab, setActiveTab] = useState<'list' | 'maintenance'>('list');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [manufacturerFilter, setManufacturerFilter] = useState<string>('all'); // Add filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [showModal, setShowModal] = useState(false);
  // Foto escolhida para uma peça NOVA (só é enviada depois que a peça é criada).
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  useEffect(() => {
    if (!pendingPhoto) { setPendingPreview(''); return; }
    const url = URL.createObjectURL(pendingPhoto);
    setPendingPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingPhoto]);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<Partial<Part>>({
    name: '', code: '', category: '', quantity: 0, minStock: 0, price: 0, location: '', imageUrl: ''
  });

  const canDelete = can(user, 'delete');
  const canCount = can(user, 'inventory.adjust');
  const canReceive = can(user, 'stock.receive');
  const canPhoto = can(user, 'inventory.photo');
  const [adjustPart, setAdjustPart] = useState<Part | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [detailId, setDetailId] = useState<string | null>(searchParams.get('peca'));
  // Link direto para a ficha (?peca=...): abre e limpa o endereço, para o "voltar" não reabrir.
  useEffect(() => {
    if (!searchParams.get('peca')) return;
    setDetailId(searchParams.get('peca'));
    const next = new URLSearchParams(searchParams); next.delete('peca');
    setSearchParams(next, { replace: true });
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps
  const detailPart = detailId ? parts.find((p) => p.id === detailId) ?? null : null;
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [movementsPart, setMovementsPart] = useState<Part | null>(null);
  const [showCount, setShowCount] = useState(false);
  // Reservas: peças já escolhidas em orçamentos/vendas abertos que ainda não baixaram do estoque.
  const reserved = useMemo(() => reservedByPart(orders, purchaseOrders), [orders, purchaseOrders]);
  const stockTotals = useMemo(() => ({
    units: parts.reduce((s, p) => s + Math.max(0, Number(p.quantity) || 0), 0),
    out: parts.filter((p) => (Number(p.quantity) || 0) <= 0).length,
  }), [parts]);
  const deleteWithConfirm = async (part: Part) => {
    if (await confirmAction({ message: 'Excluir esta peça definitivamente?', danger: true, confirmLabel: 'Excluir' })) deletePart(part.id);
  };
  const alertCount = useMemo(() => parts.filter((p) => availabilityOf(p, reserved).level !== 'ok').length, [parts, reserved]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkEdit, setBulkEdit] = useState<BulkEditState>(emptyBulkEdit);
  const [bulkSaving, setBulkSaving] = useState(false);

  // Com um local escolhido, a lista segue a ordem da prateleira (quem conta anda sem voltar).
  const filterThenSort = (list: Part[]) => (locationFilter ? sortByLocation(list) : list);
  const filteredParts = filterThenSort(parts.filter(p => {
    const search = searchTerm.toLowerCase();
    const name = p.name?.toLowerCase() || '';
    const code = p.code?.toLowerCase() || '';
    const sku = p.skuManufacturer?.toLowerCase() || '';
    const ncmDigits = normalizeNcm(searchTerm);
    if (!matchesLocation(p, locationFilter)) return false;
    const matchesSearch = name.includes(search) || code.includes(search) || sku.includes(search) || (p.location || '').toLowerCase().includes(search)
      || (ncmDigits.length >= 4 && (p.ncm || '').startsWith(ncmDigits));
    if (alertsOnly && availabilityOf(p, reserved).level === 'ok') return false;

    if (manufacturerFilter === 'all') return matchesSearch;
    return matchesSearch && p.manufacturer === manufacturerFilter;
  }));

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
      imageUrl: '',
      manufacturer: 'Aputure',
      unitsPerPackage: 1
    });
    setPendingPhoto(null);
    setShowModal(true);
  };

  const handleOpenEdit = (part: Part) => {
    setIsEditing(true);
    setFormData({ ...part, skuManufacturer: part.skuManufacturer ?? '', ncm: formatNcm(part.ncm) });
    setPendingPhoto(null);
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

    const newId = crypto.randomUUID();
    const ok = isEditing && clean.id
      ? await updatePart(clean)
      : await addPart({ ...clean, id: newId, imageUrl: '' });
    if (ok && !isEditing && pendingPhoto) await setPartPhoto(newId, pendingPhoto); // a peça precisa existir antes da foto
    if (ok) { setPendingPhoto(null); setShowModal(false); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estoque de Peças"
        description="Saldo físico, reservas e disponibilidade das peças Aputure, Amaran, Creamsource e Astera."
        actions={activeTab === 'list' ? (
          <>
            {canCount && (
              <Button variant="secondary" icon={<ClipboardList size={16} />} onClick={() => setShowCount(true)}>Contagem</Button>
            )}
            {canPhoto && (
              <Link to="/inventory/take" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-surface-2">
                <Smartphone size={16} /> Inventário no celular
              </Link>
            )}
            {canReceive && (
              <Link to="/receiving" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-surface-2">
                <PackagePlus size={16} /> Receber mercadoria
              </Link>
            )}
            <Button icon={<Plus size={16} />} onClick={handleOpenAdd}>Nova peça</Button>
          </>
        ) : undefined}
      />

      <div role="tablist" aria-label="Seções do estoque" className="-mt-2 flex gap-1 border-b border-line">
        {([['list', 'Consulta', Package], ['maintenance', 'Manutenção', Settings]] as const).map(([id, label, Icon]) => (
          <button
            key={id} role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab === id ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted hover:text-ink'}`}
          >
            <Icon size={16} aria-hidden /> {label}
          </button>
        ))}
      </div>

      {activeTab === 'list' ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Peças cadastradas" value={parts.length.toLocaleString('pt-BR')} icon={<Package size={18} />} tone="brand" />
            <Stat label="Unidades em estoque" value={stockTotals.units.toLocaleString('pt-BR')} icon={<Boxes size={18} />} tone="blue" />
            <Stat label="Em alerta" value={alertCount} hint="baixo, reservas acima do saldo ou zerado" icon={<AlertCircle size={18} />} tone="amber" />
            <Stat label="Sem estoque" value={stockTotals.out} icon={<PackageX size={18} />} tone="red" />
          </div>

          {/* Filtros */}
          <div className="rounded-xl border border-line bg-surface shadow-card">
            <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={18} aria-hidden />
                <input
                  type="search"
                  aria-label="Buscar peça"
                  placeholder="Buscar por nome, SKU, NCM ou local…"
                  className="h-10 w-full rounded-lg border border-line-strong bg-surface pl-10 pr-4 text-sm text-ink placeholder:text-muted focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <LocationSelect parts={parts} value={locationFilter} onChange={setLocationFilter} className="h-10 w-full sm:w-56" />
                <button
                  type="button" aria-pressed={alertsOnly} onClick={() => setAlertsOnly(!alertsOnly)}
                  className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-sm font-semibold transition-colors ${alertsOnly ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' : 'border-line-strong text-ink-2 hover:bg-surface-2'}`}
                >
                  <AlertCircle size={16} aria-hidden /> Só alertas
                  <span className="rounded-full bg-surface-2 px-1.5 text-xs tabular-nums text-ink-2">{alertCount}</span>
                </button>
                <div className="flex rounded-lg border border-line-strong p-0.5" role="group" aria-label="Modo de exibição">
                  {([['list', 'Lista', ListIcon], ['grid', 'Grade', LayoutGrid]] as const).map(([mode, label, Icon]) => (
                    <button
                      key={mode} type="button" aria-pressed={viewMode === mode} aria-label={`Visualização em ${label.toLowerCase()}`} title={`Visualização em ${label.toLowerCase()}`}
                      onClick={() => setViewMode(mode)}
                      className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors ${viewMode === mode ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink-2'}`}
                    >
                      <Icon size={18} />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
              <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted">Marca</span>
              {[{ id: 'all', name: 'Todas', logoUrl: undefined as string | undefined }, ...brands].map((brand) => {
                const value = brand.id === 'all' ? 'all' : brand.name;
                const active = manufacturerFilter === value;
                return (
                  <button
                    key={brand.id} type="button" aria-pressed={active} onClick={() => setManufacturerFilter(value)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${active ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-2'}`}
                  >
                    {brand.logoUrl && <img src={brand.logoUrl} alt="" className="h-4 w-4 object-contain" />}
                    {brand.name}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => { const name = prompt('Nome da nova marca:'); if (name) addBrand(name); }}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-xs font-semibold text-muted transition-colors hover:text-ink"
              >
                <Plus size={12} aria-hidden /> Marca
              </button>
              <span className="ml-auto text-xs text-muted" aria-live="polite">
                {filteredParts.length === parts.length ? `${parts.length} peças` : `${filteredParts.length} de ${parts.length} peças`}
              </span>
            </div>
          </div>

          {/* Ações em massa */}
          {selectedIds.size > 0 && (
            <div className="sticky top-2 z-10 flex flex-col items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3 shadow-sm sm:flex-row dark:border-brand-500/30 dark:bg-brand-500/15">
              <div className="flex items-center gap-2 text-sm font-semibold text-brand-800 dark:text-brand-200">
                <CheckSquare size={18} />
                {selectedIds.size} peça(s) selecionada(s)
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <Button variant="ghost" size="sm" icon={<X size={14} />} onClick={clearSelection}>Limpar</Button>
                <Button variant="secondary" size="sm" icon={<Edit2 size={14} />} onClick={openBulkEdit} className="flex-1 sm:flex-initial">Editar em massa</Button>
                {canDelete && <Button variant="danger" size="sm" icon={<Trash2 size={14} />} onClick={handleBulkDelete} className="flex-1 sm:flex-initial">Excluir selecionados</Button>}
              </div>
            </div>
          )}

          {/* Conteúdo */}
          {filteredParts.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface shadow-card">
              <EmptyState
                title="Nenhuma peça encontrada"
                description={parts.length === 0 ? 'Cadastre a primeira peça ou registre um recebimento de mercadoria.' : 'Ajuste a busca, a marca ou desligue o filtro de alertas.'}
                icon={<Package size={24} aria-hidden />}
              />
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredParts.map((part) => {
                const a = availabilityOf(part, reserved);
                return (
                  <div key={part.id} className={`group relative overflow-hidden rounded-xl border bg-surface shadow-card transition-shadow hover:shadow-md ${selectedIds.has(part.id) ? 'border-brand-400 ring-2 ring-brand-200' : 'border-line'}`}>
                    <label className="absolute left-3 top-3 z-10 cursor-pointer rounded-md bg-surface/90 p-1 shadow-sm">
                      <input type="checkbox" className="h-4 w-4 rounded accent-brand-600" aria-label={`Selecionar ${part.name}`} checked={selectedIds.has(part.id)} onChange={() => toggleSelect(part.id)} />
                    </label>
                    <div className="flex gap-4 p-4 pl-12">
                      <PartThumb url={part.imageUrl} className="h-16 w-16" />
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 font-semibold text-ink"><button type="button" onClick={() => setDetailId(part.id)} className="text-left hover:text-brand-700 hover:underline focus-visible:underline">{part.name}</button></h3>
                        <p className="mt-0.5 font-mono text-xs text-muted">{part.code}</p>
                        <p className="text-[11px] text-muted">
                          {part.skuManufacturer && <>Fab. <span className="font-mono">{part.skuManufacturer}</span></>}
                          {part.skuManufacturer && part.ncm && ' · '}
                          {part.ncm && <>NCM {formatNcm(part.ncm)}</>}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 divide-x divide-line border-t border-line text-center">
                      <div className="px-2 py-2.5"><p className="text-[11px] uppercase tracking-wide text-muted">Saldo</p><p className={`text-base font-bold tabular-nums ${a.quantity <= 0 ? 'text-red-600' : 'text-ink'}`}>{a.quantity}</p></div>
                      <div className="px-2 py-2.5"><p className="text-[11px] uppercase tracking-wide text-muted">Reservado</p><p className="text-base font-semibold tabular-nums text-ink-2">{a.reserved}</p></div>
                      <div className="px-2 py-2.5"><p className="text-[11px] uppercase tracking-wide text-muted">Disponível</p><p className={`text-base font-bold tabular-nums ${a.available < 0 ? 'text-red-600' : 'text-ink'}`}>{a.available}</p></div>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-2 px-4 py-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold tabular-nums text-ink">{brl(part.price)}</span>
                        <StockBadge level={a.level} />
                      </div>
                      <div className="flex gap-1">
                        <IconButton size="sm" label={`Extrato de ${part.name}`} onClick={() => setMovementsPart(part)}><History size={16} /></IconButton>
                        <IconButton size="sm" label="Editar" onClick={() => handleOpenEdit(part)}><Edit2 size={16} /></IconButton>
                        {canDelete && <IconButton size="sm" label="Excluir" className="hover:!text-red-600" onClick={() => deleteWithConfirm(part)}><Trash2 size={16} /></IconButton>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="overflow-auto rounded-xl border border-line bg-surface shadow-card lg:max-h-[calc(100vh-14rem)]">
              <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-left text-sm">
                <thead className="sticky top-0 z-10 bg-surface-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="w-10 border-b border-line py-3 pl-4">
                      <input type="checkbox" className="h-4 w-4 rounded accent-brand-600" aria-label="Selecionar todas as peças filtradas" checked={allFilteredSelected} onChange={toggleSelectAll} />
                    </th>
                    <th scope="col" className="border-b border-line px-3 py-3">Peça</th>
                    <th scope="col" className="border-b border-line px-3 py-3">SKU interno</th>
                    <th scope="col" className="border-b border-line px-3 py-3">SKU fabricante</th>
                    <th scope="col" className="border-b border-line px-3 py-3">NCM</th>
                    <th scope="col" className="border-b border-line px-3 py-3">Local</th>
                    <th scope="col" className="border-b border-line px-3 py-3 text-right">Preço</th>
                    <th scope="col" className="border-b border-line px-3 py-3 text-right">Saldo</th>
                    <th scope="col" className="border-b border-line px-3 py-3 text-right">Reserv.</th>
                    <th scope="col" className="border-b border-line px-3 py-3 text-right">Disp.</th>
                    <th scope="col" className="border-b border-line px-3 py-3">Situação</th>
                    <th scope="col" className="border-b border-line py-3 pl-3 pr-4 text-right"><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredParts.map((part) => {
                    const a = availabilityOf(part, reserved);
                    const selected = selectedIds.has(part.id);
                    const cell = 'border-b border-line px-3 py-2.5 align-middle';
                    return (
                      <tr key={part.id} onClick={() => setDetailId(part.id)} className={`cursor-pointer transition-colors hover:bg-surface-2 ${selected ? 'bg-brand-50/60 dark:bg-brand-500/10' : ''}`}>
                        <td className={`${cell} pl-4`} onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" className="h-4 w-4 rounded accent-brand-600" aria-label={`Selecionar ${part.name}`} checked={selected} onChange={() => toggleSelect(part.id)} />
                        </td>
                        <td className={cell}>
                          <div className="flex min-w-[240px] items-center gap-3">
                            <PartThumb url={part.imageUrl} className="h-10 w-10 rounded-md" />
                            <div className="min-w-0">
                              <button type="button" onClick={(e) => { e.stopPropagation(); setDetailId(part.id); }} title="Abrir ficha da peça" className="line-clamp-2 text-left font-semibold leading-snug text-ink hover:text-brand-700 hover:underline focus-visible:underline">{part.name}</button>
                              {part.manufacturer && <p className="text-xs text-muted">{part.manufacturer}</p>}
                            </div>
                          </div>
                        </td>
                        <td className={`${cell} whitespace-nowrap font-mono text-xs text-ink`}>{part.code}</td>
                        <td className={`${cell} whitespace-nowrap font-mono text-xs text-ink-2`}>{part.skuManufacturer || <span className="text-muted">—</span>}</td>
                        <td className={`${cell} whitespace-nowrap font-mono text-xs text-ink-2`}>{part.ncm ? formatNcm(part.ncm) : <span className="text-muted">—</span>}</td>
                        <td className={`${cell} whitespace-nowrap text-ink-2`}>{part.location || <span className="text-muted">—</span>}</td>
                        <td className={`${cell} whitespace-nowrap text-right tabular-nums text-ink`}>{brl(part.price)}</td>
                        <td className={`${cell} text-right text-base font-bold tabular-nums ${a.quantity <= 0 ? 'text-red-600' : 'text-ink'}`}>{a.quantity}</td>
                        <td className={`${cell} text-right tabular-nums ${a.reserved > 0 ? 'font-semibold text-ink-2' : 'text-muted'}`} title={a.reserved > 0 ? 'Peças já escolhidas em orçamentos/vendas abertos' : undefined}>{a.reserved || '—'}</td>
                        <td className={`${cell} text-right font-semibold tabular-nums ${a.available < 0 ? 'text-red-600' : 'text-ink'}`}>{a.available}</td>
                        <td className={cell}><StockBadge level={a.level} /></td>
                        <td className={`${cell} pl-3 pr-4`} onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-0.5">
                            <IconButton size="sm" label={`Extrato de ${part.name}`} onClick={() => setMovementsPart(part)}><History size={16} /></IconButton>
                            <IconButton size="sm" label="Editar" onClick={() => handleOpenEdit(part)}><Edit2 size={16} /></IconButton>
                            {canDelete && <IconButton size="sm" label="Excluir" className="hover:!text-red-600" onClick={() => deleteWithConfirm(part)}><Trash2 size={16} /></IconButton>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <InventoryMaintenance onUpdate={refreshParts} />
      )}

      {detailPart && (
        <PartDetailDrawer
          part={detailPart} reserved={reserved} orders={orders} purchaseOrders={purchaseOrders} clients={clients}
          canAdjust={canCount} canReceive={canReceive} canDelete={canDelete} canOpenDocs={can(user, 'shop.access')}
          onPhoto={canPhoto ? (f) => setPartPhoto(detailPart.id, f) : undefined}
          onClose={() => setDetailId(null)}
          onEdit={(p) => { setDetailId(null); handleOpenEdit(p); }}
          onAdjust={(p) => { setDetailId(null); setAdjustPart(p); }}
          onMovements={(p) => { setDetailId(null); setMovementsPart(p); }}
          onDelete={(p) => { setDetailId(null); deleteWithConfirm(p); }}
        />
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
                  <label className="block text-sm font-medium text-ink-2 mb-1">Foto do produto</label>
                  <div className="flex items-center gap-4">
                    {pendingPreview
                      ? <img src={pendingPreview} alt="Foto escolhida" className="h-24 w-24 shrink-0 rounded-lg border border-line object-cover" />
                      : <PartThumb url={formData.imageUrl} big className="h-24 w-24 border border-line" />}
                    <div className="space-y-1.5">
                      <PartPhotoActions
                        busy={photoBusy} hasPhoto={!!pendingPhoto || isRealPhoto(formData.imageUrl)}
                        onFile={async (f) => {
                          if (isEditing && formData.id) {
                            setPhotoBusy(true);
                            const url = await setPartPhoto(formData.id, f);
                            setPhotoBusy(false);
                            if (url) setFormData((fd) => ({ ...fd, imageUrl: url }));
                          } else setPendingPhoto(f);
                        }}
                        onRemove={async () => {
                          if (pendingPhoto) { setPendingPhoto(null); return; }
                          if (isEditing && formData.id && (await clearPartPhoto(formData.id))) setFormData((fd) => ({ ...fd, imageUrl: '' }));
                        }}
                      />
                      <p className="text-xs text-muted">No celular abre a câmera. A foto é reduzida no aparelho (≈ 50 KB) para economizar espaço.</p>
                    </div>
                  </div>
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