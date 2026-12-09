/** Fotos do reparo: original no bucket privado, miniatura na tabela (é ela que o rastreio público mostra). */
import { supabase } from './supabase';
import { prepareImage } from './image';
import type { RepairPhoto } from '../types';

const BUCKET = 'repair-photos';
export const MAX_PHOTOS_PER_ORDER = 30;

export const photoFromRow = (r: any): RepairPhoto => ({
  id: r.id,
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

export async function uploadPhoto(
  orderId: string,
  file: File,
  opts: { stepId?: string; caption?: string; visibleToClient?: boolean } = {},
): Promise<void> {
  const { full, thumb } = await prepareImage(file);
  const id = uuid();
  const path = `${orderId}/${id}.jpg`;

  const up = await supabase.storage.from(BUCKET).upload(path, full, { contentType: 'image/jpeg', upsert: false });
  if (up.error) throw new Error(up.error.message);

  const ins = await supabase.from('repair_photos').insert({
    id, order_id: orderId, step_id: opts.stepId ?? null, path, thumb,
    caption: opts.caption?.trim() || null, visible_to_client: !!opts.visibleToClient,
  });
  if (ins.error) {
    await supabase.storage.from(BUCKET).remove([path]); // não deixa arquivo órfão
    throw new Error(ins.error.message);
  }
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
