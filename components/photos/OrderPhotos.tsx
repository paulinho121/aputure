import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Modal, confirmAction, toast } from '../ui';
import { compressPhoto, formatBytes, ORDER_PHOTO, type CompressedPhoto } from '../../lib/image';
import {
  deletePhoto, fetchPhotos, KIND_LABEL, MAX_PHOTOS_PER_KIND, photoLimitMessage, photoUrl, uploadPhoto,
} from '../../lib/photos';
import type { PhotoKind, RepairPhoto } from '../../types';

/** Fotos de uma OS (todas as categorias) e como recarregá-las. */
export const useOrderPhotos = (orderId: string | undefined) => {
  const [photos, setPhotos] = useState<RepairPhoto[]>([]);
  const reload = useCallback(async () => {
    if (!orderId) { setPhotos([]); return; }
    try { setPhotos(await fetchPhotos(orderId)); } catch (err) { console.error('Falha ao carregar as fotos:', err); }
  }, [orderId]);
  useEffect(() => { setPhotos([]); void reload(); }, [reload]);
  return { photos, reload };
};

/** Tirar foto (câmera traseira do celular) ou escolher da galeria. */
export const CaptureButtons = ({
  onFiles, busy, disabled, size = 'sm', camera = 'Tirar foto', gallery = 'Da galeria',
}: {
  onFiles: (files: FileList | null) => void; busy?: boolean; disabled?: boolean; size?: 'sm' | 'md' | 'lg'; camera?: string; gallery?: string;
}) => {
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap gap-2">
      <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      <input ref={gal} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      <Button size={size} icon={<Camera size={size === 'sm' ? 14 : 18} />} loading={busy} disabled={disabled} onClick={() => cam.current?.click()}>{camera}</Button>
      <Button size={size} variant="secondary" icon={<ImagePlus size={size === 'sm' ? 14 : 18} />} disabled={busy || disabled} onClick={() => gal.current?.click()}>{gallery}</Button>
    </div>
  );
};

/** Foto aberta em tamanho maior (link assinado de curta duração). */
const PhotoViewer = ({ photo, canEdit, onClose, onChanged }: { photo: RepairPhoto | null; canEdit: boolean; onClose: () => void; onChanged: () => void }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setUrl(null); setFailed(false);
    if (!photo) return;
    let cancelled = false;
    photoUrl(photo.path).then((u) => !cancelled && setUrl(u)).catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [photo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!photo) return null;
  const remove = async () => {
    if (!(await confirmAction({ message: 'Excluir esta foto? Não dá para desfazer.', danger: true, confirmLabel: 'Excluir' }))) return;
    try { await deletePhoto(photo); onChanged(); onClose(); }
    catch (err: any) { toast.error(err?.message || 'Não foi possível excluir.'); }
  };
  return (
    <Modal
      open onClose={onClose} size="lg" title={`Foto de ${KIND_LABEL[photo.kind].toLowerCase()}`}
      description={[photo.createdByName, new Date(photo.createdAt).toLocaleString('pt-BR')].filter(Boolean).join(' · ')}
      footer={
        <>
          {canEdit && <Button variant="danger" icon={<Trash2 size={14} />} onClick={remove} className="mr-auto">Excluir</Button>}
          <Button variant="secondary" onClick={onClose}>Fechar</Button>
        </>
      }
    >
      <div className="flex min-h-[200px] items-center justify-center overflow-hidden rounded-lg bg-surface-2">
        {url ? <img src={url} alt={`Foto de ${KIND_LABEL[photo.kind].toLowerCase()}`} className="max-h-[65vh] w-auto max-w-full object-contain" />
          : failed ? <p className="p-6 text-sm text-red-600">Não foi possível carregar a foto.</p>
          : photo.thumb ? <img src={photo.thumb} alt="" className="max-h-[65vh] w-auto max-w-full object-contain opacity-60" />
          : <p className="p-6 text-sm text-muted">Carregando…</p>}
      </div>
    </Modal>
  );
};

/**
 * Fotos de ENTRADA ou de SAÍDA de uma OS que já existe. Cada foto é comprimida no aparelho
 * (≈ 100–140 KB) e enviada na hora.
 */
export const OrderPhotoPanel = ({
  orderId, kind, photos, canEdit, onChanged, hint, bare,
}: {
  orderId: string; kind: Exclude<PhotoKind, 'repair'>; photos: RepairPhoto[]; canEdit: boolean; onChanged: () => void; hint?: string;
  /** Sem cartão em volta (para usar dentro de outra janela). */
  bare?: boolean;
}) => {
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const mine = photos.filter((p) => p.kind === kind);
  const shown = mine.find((p) => p.id === openId) ?? null;
  const title = kind === 'entry' ? 'Fotos da entrada' : 'Fotos da saída';

  const pick = async (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    const blocked = photoLimitMessage(photos, kind, list.length);
    if (blocked) { toast.error(blocked); return; }
    setBusy(true);
    try {
      for (const f of list) await uploadPhoto(orderId, f, { kind });
      toast.success(list.length === 1 ? 'Foto anexada.' : `${list.length} fotos anexadas.`);
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível enviar a foto.');
      onChanged();
    } finally { setBusy(false); }
  };

  const body = (
    <div className="space-y-3">
      {hint && <p className="text-xs text-muted">{hint}</p>}
      {canEdit && <CaptureButtons onFiles={pick} busy={busy} />}
      {mine.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">
          {kind === 'entry' ? 'Nenhuma foto da entrada.' : 'Nenhuma foto da saída.'}
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {mine.map((p) => (
            <li key={p.id}>
              <button
                type="button" onClick={() => setOpenId(p.id)} aria-label={`Abrir foto de ${KIND_LABEL[kind].toLowerCase()}`}
                className="block aspect-square w-full overflow-hidden rounded-lg border border-line bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              >
                {p.thumb && <img src={p.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoViewer photo={shown} canEdit={canEdit} onClose={() => setOpenId(null)} onChanged={onChanged} />
    </div>
  );

  if (bare) return body;
  return (
    <Card>
      <CardHeader
        title={title}
        description={mine.length ? `${mine.length} foto(s)` : kind === 'entry' ? 'Como o produto chegou' : 'Como o produto saiu'}
        action={mine.length === 0 ? <Badge tone="warning">Sem fotos</Badge> : <Badge tone="success">{mine.length}</Badge>}
      />
      <CardBody>{body}</CardBody>
    </Card>
  );
};

// ---------------------------------------------------------------------------
// Criação da OS: a OS ainda não existe, então as fotos esperam (já comprimidas) até ela ser salva.
// ---------------------------------------------------------------------------
export interface PendingPhoto { key: string; prepared: CompressedPhoto }

export const PendingPhotosField = ({
  value, onChange, kind = 'entry',
}: { value: PendingPhoto[]; onChange: (next: PendingPhoto[]) => void; kind?: Exclude<PhotoKind, 'repair'> }) => {
  const [busy, setBusy] = useState(false);

  const pick = async (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    if (value.length + list.length > MAX_PHOTOS_PER_KIND) {
      toast.error(`No máximo ${MAX_PHOTOS_PER_KIND} fotos de ${KIND_LABEL[kind].toLowerCase()}.`);
      return;
    }
    setBusy(true);
    const added: PendingPhoto[] = [];
    try {
      for (const f of list) added.push({ key: `${Date.now()}-${Math.random().toString(16).slice(2)}`, prepared: await compressPhoto(f, ORDER_PHOTO) });
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível ler a foto.');
    } finally {
      setBusy(false);
      if (added.length) onChange([...value, ...added]);
    }
  };

  const bytes = value.reduce((n, p) => n + p.prepared.full.size, 0);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Fotografe o produto (frente e verso), o número de série, cada acessório e qualquer avaria. Serve de prova na entrega.
      </p>
      <CaptureButtons onFiles={pick} busy={busy} size="md" />
      {value.length > 0 && (
        <>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {value.map((p, i) => (
              <li key={p.key} className="relative">
                <img src={p.prepared.thumb} alt={`Foto ${i + 1} da entrada`} className="aspect-square w-full rounded-lg border border-line object-cover" />
                <button
                  type="button" aria-label={`Remover foto ${i + 1}`} onClick={() => onChange(value.filter((x) => x.key !== p.key))}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-red-600"
                >
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">{value.length} foto(s) · {formatBytes(bytes)} no total, já reduzidas para economizar espaço.</p>
        </>
      )}
    </div>
  );
};
