import { supabase } from './supabase';

export type DocumentPrefix = 'OS' | 'OC';

/**
 * Pede ao banco o próximo número de documento (ex.: OS-2026-0042).
 * A numeração é atômica no Postgres: duas aberturas simultâneas nunca
 * recebem o mesmo número (antes o app lia o maior e somava 1 no navegador).
 */
export async function nextDocumentId(prefix: DocumentPrefix): Promise<string> {
  const { data, error } = await supabase.rpc('next_document_id', { p_prefix: prefix });
  if (error || !data) {
    throw new Error(error?.message || 'Não foi possível gerar o número do documento.');
  }
  return data as string;
}
