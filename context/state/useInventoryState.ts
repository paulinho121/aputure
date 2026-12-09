import { useCallback, useState } from 'react';
import { supabase } from '../../lib/supabase';
import {
  brandFromRow, isMissingNewPartColumns, partFromRow, partToLegacyRow, partToRow,
} from '../../lib/mappers';
import { fetchAll } from '../../lib/fetchAll';
import { toast } from '../../components/ui/Toast';
import type { Brand, Part } from '../../types';
import { loadFailed } from './loadError';

export interface QuantityUpdate {
  code: string;
  quantity: number;
  name?: string;
  price?: number;
  brandId?: string;
  manufacturer?: string;
}

const PARTS_SELECT = '*, brands(id, name, logo_url)';
const chunk = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

export function useInventoryState() {
  const [parts, setParts] = useState<Part[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);

  const fetchParts = useCallback(async () => {
    try {
      const rows = await fetchAll((from, to) => supabase.from('parts').select(PARTS_SELECT).order('id').range(from, to));
      setParts(rows.map(partFromRow).sort((a, b) => a.name.localeCompare(b.name)));
    } catch (err) {
      loadFailed('o estoque', err);
    }
  }, []);

  const fetchBrands = useCallback(async () => {
    try {
      const rows = await fetchAll((from, to) => supabase.from('brands').select('*').order('name').order('id').range(from, to));
      setBrands(rows.map(brandFromRow));
    } catch (err) {
      loadFailed('as marcas', err);
    }
  }, []);

  const addBrand = useCallback(
    async (name: string, logoUrl?: string) => {
      const { data, error } = await supabase.from('brands').insert({ name, logo_url: logoUrl }).select().single();
      if (error) {
        console.error('Erro ao adicionar marca:', error);
        toast.error('Erro ao adicionar marca: ' + error.message);
        return null;
      }
      await fetchBrands();
      return brandFromRow(data);
    },
    [fetchBrands],
  );

  /** Insere uma peça; em bancos com esquema antigo, tenta de novo sem as colunas novas. */
  const insertParts = async (rows: Partial<Part>[]) => {
    let { error } = await supabase.from('parts').insert(rows.map(partToRow));
    if (error && isMissingNewPartColumns(error.message)) {
      ({ error } = await supabase.from('parts').insert(rows.map(partToLegacyRow)));
    }
    return error;
  };

  const addPart = useCallback(
    async (part: Part): Promise<boolean> => {
      setParts((prev) => [...prev, part]); // otimista
      const error = await insertParts([part]);
      if (error) {
        console.error('Erro ao adicionar peça:', error);
        toast.error('Erro ao salvar peça no banco de dados: ' + error.message);
        setParts((prev) => prev.filter((p) => p.id !== part.id));
        return false;
      }
      await fetchParts(); // traz o id real do banco
      return true;
    },
    [fetchParts],
  );

  const bulkAddParts = useCallback(
    async (newParts: Partial<Part>[]) => {
      const { error } = await supabase.from('parts').insert(newParts.map(partToRow));
      if (error) {
        console.error('Erro na inclusão em massa:', error);
        throw error;
      }
      await fetchParts();
    },
    [fetchParts],
  );

  /**
   * Soma quantidades ao estoque por código (entrada de nota/XML). Códigos
   * repetidos na lista são somados antes; o que não existe é cadastrado.
   */
  const bulkUpdateQuantities = useCallback(
    async (updates: QuantityUpdate[]) => {
      const errors: string[] = [];
      let success = 0;
      let created = 0;

      const byCode = new Map<string, QuantityUpdate>();
      for (const u of updates) {
        const prev = byCode.get(u.code);
        byCode.set(u.code, prev ? { ...prev, quantity: prev.quantity + u.quantity } : { ...u });
      }

      // 1) Quais códigos já existem (uma consulta por lote, não por item).
      const existing = new Map<string, { id: string; quantity: number }[]>();
      for (const codes of chunk([...byCode.keys()], 200)) {
        const { data, error } = await supabase.from('parts').select('id, code, quantity').in('code', codes);
        if (error) {
          codes.forEach((c) => errors.push(`Erro em ${c}: ${error.message}`));
          codes.forEach((c) => byCode.delete(c));
          continue;
        }
        for (const row of data ?? []) existing.set(row.code, [...(existing.get(row.code) ?? []), row]);
      }

      const toCreate: QuantityUpdate[] = [];
      const toUpdate: { id: string; code: string; quantity: number }[] = [];
      for (const [code, u] of byCode) {
        const found = existing.get(code);
        if (!found) toCreate.push(u);
        else if (found.length > 1) errors.push(`Erro em ${code}: código duplicado no estoque`);
        else toUpdate.push({ id: found[0].id, code, quantity: (found[0].quantity || 0) + u.quantity });
      }

      // 2) Atualizações em paralelo, em lotes pequenos.
      for (const batch of chunk(toUpdate, 10)) {
        await Promise.all(
          batch.map(async ({ id, code, quantity }) => {
            const { error } = await supabase.from('parts').update({ quantity }).eq('id', id);
            if (error) errors.push(`Erro em ${code}: ${error.message}`);
            else success++;
          }),
        );
      }

      // 3) Cadastro dos novos: em lote; se o lote falhar, item a item para saber qual falhou.
      if (toCreate.length > 0) {
        const rowOf = (u: QuantityUpdate) => ({
          name: u.name || 'Novo item (XML)',
          code: u.code,
          quantity: u.quantity,
          price: u.price || 0,
          brand_id: u.brandId,
          manufacturer: u.manufacturer,
          category: 'Importado (XML)',
          min_stock: 5,
        });
        const { error: batchError } = await supabase.from('parts').insert(toCreate.map(rowOf));
        if (!batchError) {
          created += toCreate.length;
          success += toCreate.length;
        } else {
          for (const u of toCreate) {
            const { error } = await supabase.from('parts').insert(rowOf(u));
            if (error) errors.push(`Erro em ${u.code}: ${error.message}`);
            else {
              created++;
              success++;
            }
          }
        }
      }

      await fetchParts();
      return { success, created, errors };
    },
    [fetchParts],
  );

  const updatePart = useCallback(
    async (part: Part): Promise<boolean> => {
      setParts((prev) => prev.map((p) => (p.id === part.id ? part : p))); // otimista
      const { error } = await supabase.from('parts').update(partToRow(part)).eq('id', part.id);
      if (error) {
        console.error('Erro ao atualizar peça:', error);
        toast.error('Erro ao atualizar peça: ' + error.message);
        await fetchParts(); // volta ao que está no banco
        return false;
      }
      return true;
    },
    [fetchParts],
  );

  const deletePart = useCallback(async (partId: string) => {
    const { error } = await supabase.from('parts').delete().eq('id', partId);
    if (error) {
      console.error('Erro ao excluir peça:', error);
      toast.error('Erro ao excluir peça: ' + error.message);
      return;
    }
    setParts((prev) => prev.filter((p) => p.id !== partId));
  }, []);

  const bulkDeleteParts = useCallback(async (partIds: string[]) => {
    const { error } = await supabase.from('parts').delete().in('id', partIds);
    if (error) {
      console.error('Erro ao excluir peças em massa:', error);
      toast.error('Erro ao excluir peças em massa: ' + error.message);
      throw error;
    }
    const gone = new Set(partIds);
    setParts((prev) => prev.filter((p) => !gone.has(p.id)));
  }, []);

  const bulkUpdateParts = useCallback(
    async (updates: { id: string; changes: Partial<Part> }[]) => {
      try {
        const results = await Promise.all(
          updates.map(({ id, changes }) => {
            const db: Record<string, unknown> = {};
            if (changes.category !== undefined) db.category = changes.category;
            if (changes.location !== undefined) db.location = changes.location;
            if (changes.minStock !== undefined) db.min_stock = changes.minStock;
            if (changes.price !== undefined) db.price = changes.price;
            if (changes.brandId !== undefined) db.brand_id = changes.brandId;
            if (changes.manufacturer !== undefined) db.manufacturer = changes.manufacturer;
            return supabase.from('parts').update(db).eq('id', id);
          }),
        );
        const failed = results.filter((r) => r.error);
        if (failed.length > 0) {
          console.error('Erros na edição em massa:', failed.map((f) => f.error));
          throw new Error(`${failed.length} de ${updates.length} peça(s) não puderam ser atualizadas`);
        }
        await fetchParts();
      } catch (err: any) {
        console.error('Erro ao atualizar peças em massa:', err);
        toast.error('Erro ao atualizar peças em massa: ' + err.message);
        throw err;
      }
    },
    [fetchParts],
  );

  const reset = useCallback(() => {
    setParts([]);
    setBrands([]);
  }, []);

  return {
    parts, brands, fetchParts, fetchBrands, addBrand, addPart, bulkAddParts, bulkUpdateQuantities,
    updatePart, deletePart, bulkDeleteParts, bulkUpdateParts, reset,
  };
}
