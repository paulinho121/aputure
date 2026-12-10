/**
 * Fotos da OS (reparo, entrada e saída): arquivo comprimido no bucket privado e uma miniatura minúscula
 * na tabela (é ela que o rastreio público mostra). O banco também limita tamanho e quantidade.
 */
import { supabase } from './supabase';
import { compressPhoto, ORDER_PHOTO, type CompressedPhoto } from './image';
import type { PhotoKind, RepairPhoto } from '../types';

const BUCKET = 'repair-photos';
export const MAX_PHOTOS_PER_ORDER = 40;
/** Entrada e saída: poucas fotos bem tiradas bastam (produto, nº de série, acessórios, avarias). */
export const MAX_PHOTOS_PER_KIND = 12;

export const KIND_LABEL: Record<PhotoKind, string> = { repair: 'Reparo', entry: 'Entrada', exit: 'Saída' };

/** Quantas fotos de cada tipo a OS já tem. */
export const countByKind = (photos: Pick<RepairPhoto, 'kind'>[]) => ({
  repair: photos.filter((p) => p.kind === 'repair').length,
  entry: photos.filter((p) => p.kind === 'entry').length,
  exit: photos.filter((p) => p.kind === 'exit').length,
});

/** Mensagem se não couber mais foto, ou `null` se couber. */
export const photoLimitMessage = (photos: Pick<RepairPhoto, 'kind'>[], kind: PhotoKind, adding: number): string | null => {
  if (photos.length + adding > MAX_PHOTOS_PER_ORDER) return `Limite de ${MAX_PHOTOS_PER_ORDER} fotos por OS. Exclua alguma antes de enviar mais.`;
  if (kind !== 'repair' && countByKind(photos)[kind] + adding > MAX_PHOTOS_PER_KIND)
    return `Limite de ${MAX_PHOTOS_PER_KIND} fotos de ${KIND_LABEL[kind].toLowerCase()} por OS.`;
  return null;
};

export const photoFromRow = (r: any): RepairPhoto => ({
  id: r.id,
  kind: (r.kind as PhotoKind) ?? 'repair',
  orderId: r.order_id,
  stepId: r.step_id ?? undefined,
  path: r.path,
  thumb: r.thumb ?? undefined,
  caption: r.caption ?? undefined,
  visibleToClient: !!r.visible_to_client,
  createdByName: r.created_by_name ?? undefined,
  createdAt: r.created_at,
});

const must = <T,>(res: { data: T; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data;
};

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

export const fetchPhotos = async (orderId: string): Promise<RepairPhoto[]> =>
  (must(await supabase.from('repair_photos').select('*').eq('order_id', orderId).order('created_at', { ascending: true })) ?? []).map(photoFromRow);

export interface UploadOpts { kind?: PhotoKind; stepId?: string; caption?: string; visibleToClient?: boolean }

/** Envia uma foto JÁ comprimida (usada quando a OS ainda não existia na hora de tirar a foto). */
export async function uploadPrepared(orderId: string, prepared: Pick<CompressedPhoto, 'full' | 'thumb' | 'mime' | 'ext'>, opts: UploadOpts = {}): Promise<void> {
  const kind = opts.kind ?? 'repair';
  const id = uuid();
  const path = `${orderId}/${kind}/${id}.${prepared.ext}`;

  const up = await supabase.storage.from(BUCKET).upload(path, prepared.full, { contentType: prepared.mime, upsert: false, cacheControl: '31536000' });
  if (up.error) throw new Error(up.error.message);

  const ins = await supabase.from('repair_photos').insert({
    id, order_id: orderId, kind, step_id: opts.stepId ?? null, path, thumb: prepared.thumb,
    caption: opts.caption?.trim() || null, visible_to_client: !!opts.visibleToClient,
  });
  if (ins.error) {
    await supabase.storage.from(BUCKET).remove([path]); // não deixa arquivo órfão
    throw new Error(ins.error.message);
  }
}

/** Comprime no aparelho (≈ 100–140 KB) e envia. */
export async function uploadPhoto(orderId: string, file: File, opts: UploadOpts = {}): Promise<void> {
  await uploadPrepared(orderId, await compressPhoto(file, ORDER_PHOTO), opts);
}

export const updatePhoto = async (id: string, patch: { caption?: string; visibleToClient?: boolean }) =>
  must(
    await supabase.from('repair_photos').update({
      ...(patch.caption !== undefined && { caption: patch.caption.trim() || null }),
      ...(patch.visibleToClient !== undefined && { visible_to_client: patch.visibleToClient }),
    }).eq('id', id),
  );

export async function deletePhoto(photo: Pick<RepairPhoto, 'id' | 'path'>): Promise<void> {
  must(await supabase.from('repair_photos').delete().eq('id', photo.id));
  await supabase.storage.from(BUCKET).remove([photo.path]).catch(() => {}); // melhor esforço
}

/** Link assinado (curta duração) da foto em tamanho maior. */
export async function photoUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'Não foi possível abrir a foto.');
  return data.signedUrl;
}

/** Caminhos dos arquivos de uma OS (para limpar o bucket depois de excluí-la). */
export const photoPathsOf = async (orderId: string): Promise<string[]> =>
  (must(await supabase.from('repair_photos').select('path').eq('order_id', orderId)) ?? []).map((r: any) => r.path as string);

export const removePhotoFiles = async (paths: string[]) => {
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths).catch(() => {});
};
