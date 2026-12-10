/** Quanto do plano grátis do Supabase já foi usado, e como liberar espaço das fotos antigas. */
import { supabase } from './supabase';

export const FREE_DB_BYTES = 500 * 1024 * 1024;       // banco de dados
export const FREE_FILES_BYTES = 1024 * 1024 * 1024;   // arquivos (Storage)

export interface BucketUsage { bucket: string; files: number; bytes: number }
export interface StorageUsage { dbBytes: number; buckets: BucketUsage[]; photoRows: number; photoThumbBytes: number }

export const BUCKET_LABEL: Record<string, string> = {
  'repair-photos': 'Fotos das OS (entrada, saída, reparo)',
  'part-photos': 'Fotos do estoque',
  'payment-proofs': 'Comprovantes de pagamento',
  'aputure-cloud': 'Nuvem',
};

export const usageFromJson = (j: any): StorageUsage => ({
  dbBytes: Number(j?.db_bytes) || 0,
  buckets: (Array.isArray(j?.buckets) ? j.buckets : []).map((b: any) => ({ bucket: String(b.bucket), files: Number(b.files) || 0, bytes: Number(b.bytes) || 0 })),
  photoRows: Number(j?.photo_rows) || 0,
  photoThumbBytes: Number(j?.photo_thumb_bytes) || 0,
});

export const filesTotal = (u: StorageUsage) => u.buckets.reduce((n, b) => n + b.bytes, 0);

export type UsageTone = 'ok' | 'warn' | 'danger';
export const usageTone = (used: number, limit: number): UsageTone => {
  const pct = limit > 0 ? used / limit : 0;
  return pct >= 0.9 ? 'danger' : pct >= 0.7 ? 'warn' : 'ok';
};

const must = <T,>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

export const fetchStorageUsage = async (): Promise<StorageUsage> => usageFromJson(must(await supabase.rpc('storage_usage')));

export interface OldPhotos { count: number; bytes: number; paths: string[] }

/** Fotos de OS já entregues há mais de `days` dias (só consulta). */
export const previewOldPhotos = async (days: number): Promise<OldPhotos> => {
  const j: any = must(await supabase.rpc('old_order_photos', { p_days: days }));
  return { count: Number(j?.count) || 0, bytes: Number(j?.bytes) || 0, paths: Array.isArray(j?.paths) ? j.paths : [] };
};

/**
 * Apaga primeiro os ARQUIVOS e só então os registros: se a remoção falhar no meio, nada é perdido
 * dos registros (não sobram arquivos ocupando espaço sem ninguém apontando para eles).
 */
export const purgeOldPhotos = async (days: number, paths: string[]): Promise<number> => {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await supabase.storage.from('repair-photos').remove(paths.slice(i, i + 100));
    if (error) throw new Error(error.message);
  }
  return Number(must(await supabase.rpc('purge_old_order_photos', { p_days: days }))) || 0;
};
