/**
 * Foto do produto no estoque. Bucket público (só fotos de peças): o endereço fica em parts.image_url
 * (≈ 100 caracteres, nada de imagem dentro do banco) e o navegador guarda a foto em cache por 1 ano,
 * então ver a lista de novo não gasta transferência. Cada foto tem uma miniatura (_t) para listas.
 */
import { supabase } from './supabase';
import { compressPhoto, PART_PHOTO } from './image';

const BUCKET = 'part-photos';

/** Endereços antigos de teste (picsum) não são fotos do produto de verdade. */
export const isRealPhoto = (url?: string | null): url is string => !!url && !/picsum\.photos/.test(url);

/** Miniatura (≈ 4 KB) da foto; endereços de fora do bucket são usados como estão. */
export const partThumbUrl = (url?: string | null): string | undefined =>
  !isRealPhoto(url) ? undefined : url.includes(`/${BUCKET}/`) ? url.replace(/(\.[a-z]+)(\?.*)?$/i, '_t$1$2') : url;

/** Caminho dentro do bucket a partir do endereço público (ou \`null\` se a foto não é nossa). */
export const partPhotoPath = (url?: string | null): string | null => {
  if (!isRealPhoto(url)) return null;
  const i = url.indexOf(`/${BUCKET}/`);
  return i < 0 ? null : decodeURIComponent(url.slice(i + BUCKET.length + 2).split('?')[0]);
};

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

/** Comprime (≈ 40–60 KB), envia foto + miniatura e devolve o endereço público da foto. */
export async function uploadPartPhoto(partId: string, file: Blob): Promise<string> {
  const c = await compressPhoto(file, PART_PHOTO);
  const id = uuid();
  const path = `${partId}/${id}.${c.ext}`;
  const thumbPath = `${partId}/${id}_t.${c.ext}`;
  const opts = { contentType: c.mime, upsert: false, cacheControl: '31536000' };

  const up = await supabase.storage.from(BUCKET).upload(path, c.full, opts);
  if (up.error) throw new Error(up.error.message);
  const upThumb = await supabase.storage.from(BUCKET).upload(thumbPath, c.thumbBlob, opts);
  if (upThumb.error) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw new Error(upThumb.error.message);
  }
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Apaga a foto e a miniatura antigas (melhor esforço: falhar aqui não atrapalha nada). */
export async function removePartPhoto(url?: string | null): Promise<void> {
  const path = partPhotoPath(url);
  if (!path) return;
  await supabase.storage.from(BUCKET).remove([path, path.replace(/(\.[a-z]+)$/i, '_t$1')]).catch(() => {});
}
