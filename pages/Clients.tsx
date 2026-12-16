import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { Search, Plus, User, Phone, Mail, MapPin, ArrowRight, ArrowLeft, LayoutGrid, List as ListIcon, Save } from 'lucide-react';
import { Client } from '../types';
import { ModalShell } from '../components/ui';

const Clients = () => {
  const { clients, addClient, updateClient } = useApp();
  const [params] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState(params.get('busca') ?? '');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [showAddModal, setShowAddModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [step, setStep] = useState(1);
  const [newClient, setNewClient] = useState<Partial<Client>>({
    name: '', document: '', email: '', phone: '',
    zipCode: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '', notes: ''
  });

  const filteredClients = clients.filter(c => {
    const searchLower = searchTerm.toLowerCase();
    const searchNumbers = searchTerm.replace(/\D/g, '');
    const clientNumbers = c.document.replace(/\D/g, '');

    return (
      c.name.toLowerCase().includes(searchLower) ||
      (searchNumbers !== '' && clientNumbers.includes(searchNumbers)) ||
      c.document.includes(searchTerm)
    );
  });

  const handleAddClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      setStep(2);
      return;
    }

    // Construct full address for backward compatibility if needed, but we mostly use the structured fields now if available
    const fullAddress = `${newClient.street}, ${newClient.number} ${newClient.complement ? '- ' + newClient.complement : ''} - ${newClient.neighborhood}, ${newClient.city} - ${newClient.state} (${newClient.zipCode})`;

    if (isEditing && newClient.id) {
      updateClient({
        ...newClient as Client,
        address: newClient.address || fullAddress
      });
    } else {
      addClient({
        ...newClient as Client,
        address: fullAddress,
        id: crypto.randomUUID()
      });
    }

    closeModal();
  };

  const closeModal = () => {
    setShowAddModal(false);
    setIsEditing(false);
    setStep(1);
    setNewClient({
      name: '', document: '', email: '', phone: '',
      zipCode: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '', notes: ''
    });
  };

  const handleEditClick = (client: Client) => {
    setIsEditing(true);
    setNewClient({ ...client });
    setStep(1);
    setShowAddModal(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-2xl font-bold text-ink">Clientes</h1>
        <button
          onClick={() => {
            setIsEditing(false);
            setNewClient({
              name: '', document: '', email: '', phone: '',
              zipCode: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: ''
            });
            setStep(1);
            setShowAddModal(true);
          }}
          className="bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors shadow-sm w-full sm:w-auto"
        >
          <Plus size={18} />
          Novo Cliente
        </button>
      </div>

      <div className="flex flex-col gap-4">
        <div className="bg-surface p-4 rounded-xl shadow-sm border border-line flex-1">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" size={18} />
            <input
              type="text"
              placeholder="Buscar por nome, documento ou email..."
              className="w-full pl-10 pr-4 py-2 border border-line rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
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
      </div>

      {viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredClients.map(client => (
            <div key={client.id} className="bg-surface p-6 rounded-xl shadow-sm border border-line hover:shadow-md transition-all">
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-surface-2 flex items-center justify-center text-muted">
                    <User size={24} />
                  </div>
                  <div>
                    <h3 className="font-bold text-lg text-ink">{client.name}</h3>
                    <p className="text-sm text-muted font-mono">{client.document}</p>
                  </div>
                </div>
                <button
                  onClick={() => handleEditClick(client)}
                  className="text-sm text-brand-700 font-medium hover:underline"
                >
                  Detalhes / Editar
                </button>
              </div>

              <div className="space-y-2 text-sm text-ink-2">
                <div className="flex items-center gap-2">
                  <Mail size={16} className="text-muted" />
                  <span>{client.email}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone size={16} className="text-muted" />
                  <span>{client.phone}</span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin size={16} className="text-muted" />
                  <span className="truncate">{client.address}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-surface rounded-xl shadow-sm border border-line overflow-x-auto">
          <table className="w-full text-left min-w-[640px]">
            <thead className="bg-surface-2 text-muted text-xs uppercase font-semibold">
              <tr>
                <th className="px-4 md:px-6 py-3">Nome / Documento</th>
                <th className="px-4 md:px-6 py-3">Contato</th>
                <th className="px-4 md:px-6 py-3">Endereço</th>
                <th className="px-4 md:px-6 py-3 text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredClients.map(client => (
                <tr key={client.id} className="hover:bg-surface-2 transition-colors">
                  <td className="px-4 md:px-6 py-4">
                    <div>
                      <div className="font-medium text-ink">{client.name}</div>
                      <div className="text-xs font-mono text-muted">{client.document}</div>
                    </div>
                  </td>
                  <td className="px-4 md:px-6 py-4">
                    <div className="text-sm text-ink-2 space-y-1">
                      <div className="flex items-center gap-1">
                        <Mail size={12} className="text-muted" /> {client.email}
                      </div>
                      <div className="flex items-center gap-1">
                        <Phone size={12} className="text-muted" /> {client.phone}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 md:px-6 py-4 text-sm text-ink-2 max-w-xs truncate" title={client.address}>
                    {client.address}
                  </td>
                  <td className="px-4 md:px-6 py-4 text-center">
                    <div className="flex justify-end flex-1">
                      <button
                        onClick={() => handleEditClick(client)}
                        className="text-sm text-brand-700 font-medium hover:underline"
                      >
                        Detalhes / Editar
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showAddModal && (
        <ModalShell onClose={closeModal}>
          <div className="bg-surface rounded-2xl p-6 w-full max-w-lg shadow-2xl">
            <div className="flex justify-between items-center mb-6">
              <div>
                <h2 className="text-xl font-bold">{isEditing ? 'Editar Cliente' : 'Novo Cliente'}</h2>
                <p className="text-sm text-muted">Etapa {step} de 2: {step === 1 ? 'Dados Pessoais' : 'Endereço e Contato'}</p>
              </div>
              <div className="flex gap-2 mb-6">
                <div className={`h-2 w-8 rounded-full ${step >= 1 ? 'bg-brand-600' : 'bg-line'}`} />
                <div className={`h-2 w-8 rounded-full ${step >= 2 ? 'bg-brand-600' : 'bg-line'}`} />
              </div>
            </div>

            <form onSubmit={handleAddClient} className="space-y-4">
              {step === 1 ? (
                // STEP 1: Personal Data
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-ink-2 mb-1">Nome Completo</label>
                    <input required type="text" className="w-full p-2 border rounded-lg" value={newClient.name} onChange={e => setNewClient({ ...newClient, name: e.target.value })} autoFocus />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-ink-2 mb-1">CPF / CNPJ</label>
                    <input required type="text" className="w-full p-2 border rounded-lg" value={newClient.document} onChange={e => setNewClient({ ...newClient, document: e.target.value })} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-ink-2 mb-1">E-mail</label>
                      <input required type="email" className="w-full p-2 border rounded-lg" value={newClient.email} onChange={e => setNewClient({ ...newClient, email: e.target.value })} />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink-2 mb-1">Telefone</label>
                      <input required type="tel" className="w-full p-2 border rounded-lg" value={newClient.phone} onChange={e => setNewClient({ ...newClient, phone: e.target.value })} />
                    </div>
                  </div>
                </div>
              ) : (
                // STEP 2: Address
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4">
                    <div className="col-span-1">
                      <label className="block text-sm font-medium text-ink-2 mb-1">CEP</label>
                      <input
                        required
                        type="text"
                        className="w-full p-2 border rounded-lg"
                        value={newClient.zipCode}
                        onChange={async (e) => {
                          const cep = e.target.value.replace(/\D/g, '');
                          setNewClient({ ...newClient, zipCode: cep });

                          if (cep.length === 8) {
                            try {
                              const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
                              const data = await response.json();

                              if (!data.erro) {
                                setNewClient(prev => ({
                                  ...prev,
                                  zipCode: cep,
                                  street: data.logradouro,
                                  neighborhood: data.bairro,
                                  city: data.localidade,
                                  state: data.uf
                                }));
                              }
                            } catch (error) {
                              console.error('Erro ao buscar CEP:', error);
                            }
                          }
                        }}
                        maxLength={8}
                        autoFocus
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium text-ink-2 mb-1">Cidade</label>
                      <input required type="text" className="w-full p-2 border rounded-lg bg-surface-2" value={newClient.city} onChange={e => setNewClient({ ...newClient, city: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-4">
                    <div className="col-span-3">
                      <label className="block text-sm font-medium text-ink-2 mb-1">Rua / Avenida</label>
                      <input required type="text" className="w-full p-2 border rounded-lg" value={newClient.street} onChange={e => setNewClient({ ...newClient, street: e.target.value })} />
                    </div>
                    <div className="col-span-1">
                      <label className="block text-sm font-medium text-ink-2 mb-1">Número</label>
                      <input required type="text" className="w-full p-2 border rounded-lg" value={newClient.number} onChange={e => setNewClient({ ...newClient, number: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-4">
                    <div className="col-span-2">
                      <label className="block text-sm font-medium text-ink-2 mb-1">Complemento</label>
                      <input type="text" className="w-full p-2 border rounded-lg" value={newClient.complement} onChange={e => setNewClient({ ...newClient, complement: e.target.value })} />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium text-ink-2 mb-1">Bairro</label>
                      <input required type="text" className="w-full p-2 border rounded-lg" value={newClient.neighborhood} onChange={e => setNewClient({ ...newClient, neighborhood: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-ink-2 mb-1">Estado (UF)</label>
                      <input required type="text" maxLength={2} className="w-full p-2 border rounded-lg uppercase" value={newClient.state} onChange={e => setNewClient({ ...newClient, state: e.target.value })} />
                    </div>
                    <div></div>
                  </div>
                </div>
              )}

              <div className="flex justify-between mt-8 pt-4 border-t border-line">
                {step === 2 ? (
                  <button type="button" onClick={() => setStep(1)} className="flex items-center gap-2 px-4 py-2 text-ink-2 hover:bg-surface-2 rounded-lg">
                    <ArrowLeft size={16} />
                    Voltar
                  </button>
                ) : (
                  <button type="button" onClick={closeModal} className="px-4 py-2 text-ink-2 hover:bg-surface-2 rounded-lg">
                    Cancelar
                  </button>
                )}

                {step === 1 ? (
                  <button type="submit" className="flex items-center gap-2 px-6 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700">
                    Próximo
                    <ArrowRight size={16} />
                  </button>
                ) : (
                  <button type="submit" className="flex items-center gap-2 px-6 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700">
                    <Save size={18} /> {isEditing ? 'Salvar Alterações' : 'Salvar Cliente'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </ModalShell>
      )}
    </div>
  );
};

export default Clients;