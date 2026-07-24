import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { Search, Plus, AlertCircle, Filter, Package, Settings, Database, LayoutGrid, List as ListIcon, Edit2, Trash2, CheckSquare, Square, X } from 'lucide-react';
import { Part } from '../types';
import InventoryMaintenance from '../components/inventory/InventoryMaintenance';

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
  const { parts, addPart, updatePart, deletePart, bulkDeleteParts, bulkUpdateParts, refreshParts, brands, addBrand } = useApp();
  const [activeTab, setActiveTab] = useState<'list' | 'maintenance'>('list');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [manufacturerFilter, setManufacturerFilter] = useState<string>('all'); // Add filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<Partial<Part>>({
    name: '', code: '', category: '', quantity: 0, minStock: 0, price: 0, location: '', imageUrl: ''
  });

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [bulkEdit, setBulkEdit] = useState<BulkEditState>(emptyBulkEdit);
  const [bulkSaving, setBulkSaving] = useState(false);

  const filteredParts = parts.filter(p => {
    const search = searchTerm.toLowerCase();
    const name = p.name?.toLowerCase() || '';
    const code = p.code?.toLowerCase() || '';
    const matchesSearch = name.includes(search) || code.includes(search);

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
    if (!confirm(`Excluir ${selectedIds.size} peça(s) definitivamente? Essa ação não pode ser desfeita.`)) return;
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
      alert('Selecione ao menos um campo para alterar.');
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
    setFormData({ ...part });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.code) return;

    if (isEditing && formData.id) {
      await updatePart(formData as Part);
    } else {
      await addPart({
        ...formData as Part,
        id: crypto.randomUUID(), // Valid UUID format for temporary ID
        imageUrl: formData.imageUrl || 'https://picsum.photos/200'
      });
    }
    setShowModal(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Estoque de Peças</h1>
          <p className="text-slate-500 text-sm">Gerenciamento de componentes Aputure e Astera</p>
        </div>

        <div className="flex bg-white p-1 rounded-lg border border-slate-200 shadow-sm w-full md:w-auto">
          <button
            onClick={() => setActiveTab('list')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors flex-1 md:flex-initial ${activeTab === 'list'
              ? 'bg-blue-50 text-blue-600'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
          >
            <Package size={18} />
            <span className="hidden sm:inline">Consulta</span>
          </button>
          <button
            onClick={() => setActiveTab('maintenance')}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors flex-1 md:flex-initial ${activeTab === 'maintenance'
              ? 'bg-blue-50 text-blue-600'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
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
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
              >
                Todos
              </button>
              {brands.map(brand => (
                <button
                  key={brand.id}
                  onClick={() => setManufacturerFilter(brand.name as any)}
                  className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-bold border transition-all flex items-center gap-1 sm:gap-2 justify-center ${manufacturerFilter === brand.name
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                >
                  {brand.logoUrl && <img src={brand.logoUrl} alt={brand.name} className="w-4 h-4 sm:w-5 sm:h-5 object-contain" />}
                  <span>{brand.name}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              {/* View Toggles */}
              <div className="flex bg-white p-1 rounded-lg border border-slate-200 shadow-sm w-fit">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-2 rounded-md transition-colors ${viewMode === 'grid' ? 'bg-slate-100 text-slate-800' : 'text-slate-400 hover:text-slate-600'}`}
                  title="Visualização em Grade"
                >
                  <LayoutGrid size={20} />
                </button>
                <button
                  onClick={() => setViewMode('list')}
                  className={`p-2 rounded-md transition-colors ${viewMode === 'list' ? 'bg-slate-100 text-slate-800' : 'text-slate-400 hover:text-slate-600'}`}
                  title="Visualização em Lista"
                >
                  <ListIcon size={20} />
                </button>
              </div>

              <button
                onClick={handleOpenAdd}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors shadow-sm w-full sm:w-auto"
              >
                <Plus size={18} />
                Nova Peça
              </button>

              <button
                onClick={() => {
                  const name = prompt('Nome da nova marca:');
                  if (name) addBrand(name);
                }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors border border-slate-200 w-full sm:w-auto"
              >
                <Database size={18} />
                Cadastrar Marca
              </button>
            </div>
          </div>

          {/* Filters */}
          <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-100 flex flex-col md:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                type="text"
                placeholder="Buscar por nome, código ou categoria..."
                className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <button className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50">
              <Filter size={18} />
              <span>Filtros</span>
            </button>
            <label className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                className="w-4 h-4 rounded accent-emerald-600"
                checked={allFilteredSelected}
                onChange={toggleSelectAll}
                disabled={filteredParts.length === 0}
              />
              <span className="text-sm">Selecionar todos ({filteredParts.length})</span>
            </label>
          </div>

          {/* Bulk actions bar */}
          {selectedIds.size > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3 sticky top-2 z-10 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                <CheckSquare size={18} />
                {selectedIds.size} peça(s) selecionada(s)
              </div>
              <div className="flex gap-2 w-full sm:w-auto">
                <button
                  onClick={clearSelection}
                  className="flex items-center gap-1 px-3 py-2 text-sm text-slate-600 hover:bg-white rounded-lg transition-colors"
                >
                  <X size={14} /> Limpar
                </button>
                <button
                  onClick={openBulkEdit}
                  className="flex items-center gap-1 px-3 py-2 text-sm bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-100 rounded-lg font-medium transition-colors flex-1 sm:flex-initial justify-center"
                >
                  <Edit2 size={14} /> Editar em massa
                </button>
                <button
                  onClick={handleBulkDelete}
                  className="flex items-center gap-1 px-3 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors flex-1 sm:flex-initial justify-center"
                >
                  <Trash2 size={14} /> Excluir selecionados
                </button>
              </div>
            </div>
          )}

          {/* Content */}
          {viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              {filteredParts.map(part => (
                <div key={part.id} className={`bg-white rounded-xl shadow-sm border overflow-hidden hover:shadow-md transition-shadow group relative ${selectedIds.has(part.id) ? 'border-emerald-400 ring-2 ring-emerald-200' : 'border-slate-100'}`}>
                  <button
                    onClick={() => toggleSelect(part.id)}
                    className="absolute top-3 left-3 z-10 bg-white/90 rounded-md p-0.5 shadow-sm"
                    title="Selecionar"
                  >
                    {selectedIds.has(part.id) ? <CheckSquare size={20} className="text-emerald-600" /> : <Square size={20} className="text-slate-300" />}
                  </button>
                  <div className="flex p-4 gap-4">
                    <img src={part.imageUrl} alt={part.name} className="w-20 h-20 object-cover rounded-lg bg-slate-100" />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start">
                        <h3 className="font-bold text-slate-800 truncate">{part.name}</h3>
                        {part.quantity <= part.minStock && (
                          <div className="text-red-500" title="Estoque Baixo">
                            <AlertCircle size={18} />
                          </div>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-500 mb-2">{part.code}</p>
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-sm text-slate-600 bg-slate-100 px-2 py-1 rounded-md">
                          Loc: {part.location}
                        </span>
                        <div className="text-right">
                          <p className="text-xs text-slate-400">Qtd</p>
                          <p className={`font-bold ${part.quantity <= part.minStock ? 'text-red-600' : 'text-slate-800'}`}>
                            {part.quantity} un
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="bg-slate-50 px-4 py-2 border-t border-slate-100 flex justify-between items-center">
                    <span className="text-sm font-medium text-slate-600">R$ {part.price.toFixed(2)}</span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleOpenEdit(part)}
                        className="text-xs text-slate-500 hover:text-emerald-600 font-medium flex items-center gap-1 transition-colors"
                      >
                        <Edit2 size={12} /> Editar
                      </button>
                      <button
                        onClick={() => { if(confirm('Excluir esta peça definitivamente?')) deletePart(part.id) }}
                        className="text-xs text-red-400 hover:text-red-600 font-medium flex items-center gap-1 transition-colors"
                      >
                        <Trash2 size={12} /> Excluir
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-x-auto">
              <table className="w-full text-left min-w-[640px]">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-semibold">
                  <tr>
                    <th className="px-4 md:px-6 py-3 w-10">
                      <input
                        type="checkbox"
                        className="w-4 h-4 rounded accent-emerald-600"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAll}
                        disabled={filteredParts.length === 0}
                      />
                    </th>
                    <th className="px-4 md:px-6 py-3">Peça</th>
                    <th className="px-4 md:px-6 py-3">Código</th>
                    <th className="px-4 md:px-6 py-3">Localização</th>
                    <th className="px-4 md:px-6 py-3 text-right">Preço</th>
                    <th className="px-4 md:px-6 py-3 text-right">Qtd</th>
                    <th className="px-4 md:px-6 py-3 text-center">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredParts.map(part => (
                    <tr key={part.id} className={`hover:bg-slate-50 transition-colors ${selectedIds.has(part.id) ? 'bg-emerald-50/60' : ''}`}>
                      <td className="px-4 md:px-6 py-4">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded accent-emerald-600"
                          checked={selectedIds.has(part.id)}
                          onChange={() => toggleSelect(part.id)}
                        />
                      </td>
                      <td className="px-4 md:px-6 py-4">
                        <div className="flex items-center gap-3">
                          <img src={part.imageUrl} alt="" className="w-8 h-8 rounded object-cover bg-slate-200" />
                          <span className="font-medium text-slate-800">{part.name}</span>
                        </div>
                      </td>
                      <td className="px-4 md:px-6 py-4 text-sm font-mono text-slate-600">{part.code}</td>
                      <td className="px-4 md:px-6 py-4 text-sm text-slate-600">{part.location}</td>
                      <td className="px-4 md:px-6 py-4 text-sm text-slate-600 text-right">R$ {part.price.toFixed(2)}</td>
                      <td className={`px-4 md:px-6 py-4 text-sm font-bold text-right ${part.quantity <= part.minStock ? 'text-red-600' : 'text-slate-600'}`}>
                        {part.quantity}
                      </td>
                      <td className="px-4 md:px-6 py-4 text-center">
                        <button
                          onClick={() => handleOpenEdit(part)}
                          className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                          title="Editar"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          onClick={() => { if(confirm('Excluir esta peça definitivamente?')) deletePart(part.id) }}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                          title="Excluir"
                        >
                          <Trash2 size={16} />
                        </button>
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

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold mb-4">{isEditing ? 'Editar Peça' : 'Adicionar Nova Peça'}</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nome da Peça</label>
                  <input required type="text" className="w-full p-2 border rounded-lg" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Código (SKU)</label>
                  <input required type="text" className="w-full p-2 border rounded-lg" value={formData.code} onChange={e => setFormData({ ...formData, code: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Categoria</label>
                  <input type="text" className="w-full p-2 border rounded-lg" value={formData.category} onChange={e => setFormData({ ...formData, category: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Fabricante</label>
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
                  <label className="block text-sm font-medium text-slate-700 mb-1">Un. por Pacote</label>
                  <input
                    type="number"
                    min="1"
                    className="w-full p-2 border rounded-lg"
                    value={formData.unitsPerPackage || 1}
                    onChange={e => setFormData({ ...formData, unitsPerPackage: parseInt(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Quantidade</label>
                  <input required type="number" className="w-full p-2 border rounded-lg" value={formData.quantity} onChange={e => setFormData({ ...formData, quantity: parseInt(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Estoque Mínimo</label>
                  <input required type="number" className="w-full p-2 border rounded-lg" value={formData.minStock} onChange={e => setFormData({ ...formData, minStock: parseInt(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Preço (R$)</label>
                  <input required type="number" step="0.01" className="w-full p-2 border rounded-lg" value={formData.price} onChange={e => setFormData({ ...formData, price: parseFloat(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Localização</label>
                  <input type="text" className="w-full p-2 border rounded-lg" value={formData.location} onChange={e => setFormData({ ...formData, location: e.target.value })} />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">URL da Imagem</label>
                  <input type="text" className="w-full p-2 border rounded-lg" value={formData.imageUrl} onChange={e => setFormData({ ...formData, imageUrl: e.target.value })} />
                  {formData.imageUrl && (
                    <div className="mt-2 text-center">
                      <img src={formData.imageUrl} alt="Preview" className="h-32 object-contain mx-auto rounded border border-slate-200" />
                    </div>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Cancelar</button>
                <button type="submit" className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700">
                  {isEditing ? 'Salvar Alterações' : 'Criar Peça'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showBulkEditModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold mb-1">Editar em massa</h2>
            <p className="text-sm text-slate-500 mb-4">
              Alterações serão aplicadas a <strong>{selectedIds.size}</strong> peça(s) selecionada(s). Marque só os campos que quer alterar — os demais permanecem como estão em cada item.
            </p>
            <form onSubmit={handleBulkEditSubmit} className="space-y-4">

              <div className="border border-slate-200 rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-slate-700 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={bulkEdit.applyCategory} onChange={e => setBulkEdit({ ...bulkEdit, applyCategory: e.target.checked })} />
                  Categoria
                </label>
                <input
                  type="text"
                  disabled={!bulkEdit.applyCategory}
                  className="w-full p-2 border rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  placeholder="Nova categoria"
                  value={bulkEdit.category}
                  onChange={e => setBulkEdit({ ...bulkEdit, category: e.target.value })}
                />
              </div>

              <div className="border border-slate-200 rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-slate-700 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={bulkEdit.applyLocation} onChange={e => setBulkEdit({ ...bulkEdit, applyLocation: e.target.checked })} />
                  Localização
                </label>
                <input
                  type="text"
                  disabled={!bulkEdit.applyLocation}
                  className="w-full p-2 border rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  placeholder="Nova localização"
                  value={bulkEdit.location}
                  onChange={e => setBulkEdit({ ...bulkEdit, location: e.target.value })}
                />
              </div>

              <div className="border border-slate-200 rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-slate-700 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={bulkEdit.applyBrand} onChange={e => setBulkEdit({ ...bulkEdit, applyBrand: e.target.checked })} />
                  Marca
                </label>
                <select
                  disabled={!bulkEdit.applyBrand}
                  className="w-full p-2 border rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  value={bulkEdit.brandId}
                  onChange={e => setBulkEdit({ ...bulkEdit, brandId: e.target.value })}
                >
                  <option value="">Selecione uma marca</option>
                  {brands.map(brand => (
                    <option key={brand.id} value={brand.id}>{brand.name}</option>
                  ))}
                </select>
              </div>

              <div className="border border-slate-200 rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-slate-700 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={bulkEdit.applyMinStock} onChange={e => setBulkEdit({ ...bulkEdit, applyMinStock: e.target.checked })} />
                  Estoque mínimo
                </label>
                <input
                  type="number"
                  disabled={!bulkEdit.applyMinStock}
                  className="w-full p-2 border rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                  value={bulkEdit.minStock}
                  onChange={e => setBulkEdit({ ...bulkEdit, minStock: parseInt(e.target.value) || 0 })}
                />
              </div>

              <div className="border border-slate-200 rounded-lg p-3">
                <label className="flex items-center gap-2 font-medium text-slate-700 mb-2">
                  <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={bulkEdit.applyPrice} onChange={e => setBulkEdit({ ...bulkEdit, applyPrice: e.target.checked })} />
                  Preço
                </label>
                <div className={`flex gap-2 ${!bulkEdit.applyPrice ? 'opacity-50' : ''}`}>
                  <select
                    disabled={!bulkEdit.applyPrice}
                    className="p-2 border rounded-lg disabled:bg-slate-50"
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
                    className="flex-1 p-2 border rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
                    placeholder={bulkEdit.priceMode === 'fixed' ? 'Ex: 49.90' : 'Ex: 10 (+10%) ou -10 (-10%)'}
                    value={bulkEdit.priceValue}
                    onChange={e => setBulkEdit({ ...bulkEdit, priceValue: parseFloat(e.target.value) || 0 })}
                  />
                </div>
                {bulkEdit.applyPrice && bulkEdit.priceMode === 'percent' && (
                  <p className="text-xs text-slate-500 mt-1">Cada peça terá seu preço atual ajustado nesse percentual, individualmente.</p>
                )}
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button type="button" onClick={() => setShowBulkEditModal(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Cancelar</button>
                <button type="submit" disabled={bulkSaving} className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50">
                  {bulkSaving ? 'Salvando...' : `Aplicar a ${selectedIds.size} peça(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Inventory;