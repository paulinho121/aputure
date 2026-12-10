import { useCallback, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { clientFromRow, clientToRow } from '../../lib/mappers';
import { fetchAll } from '../../lib/fetchAll';
import { toast } from '../../components/ui/Toast';
import type { Client } from '../../types';
import { loadFailed } from './loadError';

export function useClientsState() {
  const [clients, setClients] = useState<Client[]>([]);

  const fetchClients = useCallback(async () => {
    try {
      const rows = await fetchAll((from, to) => supabase.from('clients').select('*').order('name').order('id').range(from, to));
      setClients(rows.map(clientFromRow));
    } catch (err) {
      loadFailed('os clientes', err);
    }
  }, []);

  const addClient = useCallback(
    async (client: Client): Promise<boolean> => {
      try {
        const { error } = await supabase.from('clients').insert({ ...(client.id ? { id: client.id } : {}), ...clientToRow(client) });
        if (error) throw error;
        await fetchClients();
        return true;
      } catch (err: any) {
        console.error('Erro ao salvar cliente:', err);
        toast.error('Erro ao salvar cliente: ' + (err.message || String(err)));
        return false;
      }
    },
    [fetchClients],
  );

  const updateClient = useCallback(
    async (client: Client): Promise<boolean> => {
      try {
        const { error } = await supabase.from('clients').update(clientToRow(client)).eq('id', client.id);
        if (error) throw error;
        await fetchClients();
        return true;
      } catch (err: any) {
        console.error('Erro ao atualizar cliente:', err);
        toast.error('Erro ao atualizar cliente: ' + (err.message || String(err)));
        return false;
      }
    },
    [fetchClients],
  );

  const reset = useCallback(() => setClients([]), []);
  return { clients, fetchClients, addClient, updateClient, reset };
}
