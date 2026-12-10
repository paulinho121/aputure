import { useCallback, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import {
  brandFromRow, isMissingNewPartColumns, partFromRow, partToLegacyRow, partToRow, partToUpdateRow,
} from '../../lib/mappers';
import { receiveGoods, type ReceiptLine } from '../../lib/receiving';
import { fetchAll } from '../../lib/fetchAll';
import { removePartPhoto, uploadPartPhoto } from '../../lib/partPhotos';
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
  skuManufacturer?: string;
  ncm?: string;
}

const PARTS_SELECT = '*, brands(id, name, logo_url)';
const chunk = <T,>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

export function useInventoryState() {
  const [parts, setParts] = useState<Part[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const partsRef = useRef<Part[]>([]);
  partsRef.current = parts;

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
   * Entrada em lote (XML/PDF de nota): vira um recebimento de mercadoria. Códigos repetidos são
   * somados; o que ainda não existe é cadastrado. Cada lote de até 300 itens é um recebimento.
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

      // Quais códigos (SKU interno) já existem — uma consulta por lote.
      const existing = new Map<string, string>();
      for (const codes of chunk([...byCode.keys()], 200)) {
        const { data, error } = await supabase.from('parts').select('id, code').in('code', codes);
        if (error) {
          codes.forEach((c) => errors.push(`Erro em ${c}: ${error.message}`));
          codes.forEach((c) => byCode.delete(c));
          continue;
        }
        for (const row of data ?? []) existing.set(row.code, row.id);
      }

      const lines: (ReceiptLine & { code: string; isNew: boolean })[] = [...byCode.entries()].map(([code, u], i) => {
        const partId = existing.get(code);
        return {
          key: String(i), code, isNew: !partId, partId, qty: Math.round(u.quantity), unitCost: u.price || undefined,
          newPart: partId ? undefined : {
            name: u.name || 'Novo item (importação)', code, skuManufacturer: u.skuManufacturer, ncm: u.ncm,
            brandId: u.brandId, manufacturer: u.manufacturer, category: 'Importado', price: u.price || 0, minStock: 5,
          },
        };
      });

      const today = new Date().toISOString().slice(0, 10);
      for (const batch of chunk(lines, 300)) {
        try {
          await receiveGoods({ receivedOn: today, notes: 'Importação em lote (XML/PDF)' }, batch.filter((l) => l.qty >= 1));
          success += batch.length;
          created += batch.filter((l) => l.isNew).length;
        } catch (err: any) {
          batch.forEach((l) => errors.push(`Erro em ${l.code}: ${err.message}`));
        }
      }

      await fetchParts();
      return { success, created, errors };
    },
    [fetchParts],
  );

  /** Ajuste manual do saldo: o motivo é obrigatório e fica no extrato. */
  const adjustStock = useCallback(
    async (partId: string, newQty: number, note: string): Promise<boolean> => {
      const { error } = await supabase.rpc('adjust_stock', { p_part_id: partId, p_new_qty: newQty, p_note: note });
      if (error) {
        toast.error(error.message);
        return false;
      }
      await fetchParts();
      return true;
    },
    [fetchParts],
  );

  const updatePart = useCallback(
    async (part: Part): Promise<boolean> => {
      setParts((prev) => prev.map((p) => (p.id === part.id ? part : p))); // otimista
      const { error } = await supabase.from('parts').update(partToUpdateRow(part)).eq('id', part.id);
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

  /**
   * Troca a foto do produto: envia a nova (comprimida), grava só o endereço (sem tocar no saldo)
   * e apaga a antiga. Devolve o endereço novo, ou `null` se algo falhar (o erro já aparece na tela).
   */
  const setPartPhoto = useCallback(async (partId: string, file: Blob): Promise<string | null> => {
    try {
      const url = await uploadPartPhoto(partId, file);
      const old = partsRef.current.find((p) => p.id === partId)?.imageUrl;
      const { error } = await supabase.from('parts').update({ image_url: url }).eq('id', partId);
      if (error) {
        await removePartPhoto(url);
        throw new Error(error.message);
      }
      setParts((prev) => prev.map((p) => (p.id === partId ? { ...p, imageUrl: url } : p)));
      void removePartPhoto(old);
      return url;
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível salvar a foto.');
      return null;
    }
  }, []);

  const clearPartPhoto = useCallback(async (partId: string): Promise<boolean> => {
    const old = partsRef.current.find((p) => p.id === partId)?.imageUrl;
    const { error } = await supabase.from('parts').update({ image_url: null }).eq('id', partId);
    if (error) { toast.error(error.message); return false; }
    setParts((prev) => prev.map((p) => (p.id === partId ? { ...p, imageUrl: '' } : p)));
    void removePartPhoto(old);
    return true;
  }, []);

  const deletePart = useCallback(async (partId: string) => {
    const photo = partsRef.current.find((p) => p.id === partId)?.imageUrl;
    const { error } = await supabase.from('parts').delete().eq('id', partId);
    if (error) {
      console.error('Erro ao excluir peça:', error);
      toast.error('Erro ao excluir peça: ' + error.message);
      return;
    }
    setParts((prev) => prev.filter((p) => p.id !== partId));
    void removePartPhoto(photo);
  }, []);

  const bulkDeleteParts = useCallback(async (partIds: string[]) => {
    const { error } = await supabase.from('parts').delete().in('id', partIds);
    if (error) {
      console.error('Erro ao excluir peças em massa:', error);
      toast.error('Erro ao excluir peças em massa: ' + error.message);
      throw error;
    }
    const gone = new Set(partIds);
    partsRef.current.filter((p) => gone.has(p.id)).forEach((p) => void removePartPhoto(p.imageUrl));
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
    parts, brands, fetchParts, fetchBrands, addBrand, addPart, bulkAddParts, bulkUpdateQuantities, adjustStock,
    updatePart, setPartPhoto, clearPartPhoto, deletePart, bulkDeleteParts, bulkUpdateParts, reset,
  };
}
