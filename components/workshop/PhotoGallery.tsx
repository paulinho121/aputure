import React, { useEffect, useRef, useState } from 'react';
import { Camera, Eye, EyeOff, ImagePlus, Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, Field, Input, Modal, Select, confirmAction, toast } from '../ui';
import { deletePhoto, MAX_PHOTOS_PER_ORDER, photoUrl, updatePhoto, uploadPhoto } from '../../lib/photos';
import { cn } from '../../lib/cn';
import type { RepairPhoto, RepairStep } from '../../types';

/** Envia fotos (reduzidas no aparelho) e avisa a tela para recarregar. */
export const usePhotoUpload = (orderId: string, count: number, onDone: () => void) => {
  const [busy, setBusy] = useState(false);
  const pick = async (files: FileList | null, opts: { stepId?: string; visibleToClient?: boolean; caption?: string } = {}) => {
    const list = Array.from(files ?? []);
    if (list.length === 0) return;
    if (count + list.length > MAX_PHOTOS_PER_ORDER) {
      toast.error(`Limite de ${MAX_PHOTOS_PER_ORDER} fotos por OS. Exclua alguma antes de enviar mais.`);
      return;
    }
    setBusy(true);
    try {
      for (const file of list) await uploadPhoto(orderId, file, { ...opts, kind: 'repair' });
      toast.success(list.length === 1 ? 'Foto anexada.' : `${list.length} fotos anexadas.`);
      onDone();
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível enviar a foto.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, pick };
};

/** Botão de câmera de uma etapa (no celular abre a câmera traseira). */
export const StepPhotoButton = ({
  stepTitle, busy, onPick,
}: { stepTitle: string; busy: boolean; onPick: (files: FileList | null) => void }) => {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { onPick(e.target.files); e.target.value = ''; }} />
      <button
        type="button" disabled={busy} onClick={() => ref.current?.click()}
        aria-label={`Anexar foto à etapa: ${stepTitle}`} title="Anexar foto"
        className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50"
      >
        <Camera size={16} aria-hidden />
      </button>
    </>
  );
};

const PhotoDialog = ({
  photo, steps, canEdit, onClose, onChanged,
}: { photo: RepairPhoto | null; steps: RepairStep[]; canEdit: boolean; onClose: () => void; onChanged: () => void }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUrl(null); setFailed(false); setCaption(photo?.caption ?? '');
    if (!photo) return;
    let cancelled = false;
    photoUrl(photo.path).then((u) => !cancelled && setUrl(u)).catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [photo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!photo) return <Modal open={false} onClose={onClose} title="Foto">{null}</Modal>;
  const step = steps.find((s) => s.id === photo.stepId);

  const save = async (patch: Parameters<typeof updatePhoto>[1]) => {
    try { await updatePhoto(photo.id, patch); onChanged(); }
    catch (err: any) { toast.error(err?.message || 'Não foi possível salvar.'); }
  };
  const remove = async () => {
    if (!(await confirmAction({ message: 'Excluir esta foto? Não dá para desfazer.', danger: true, confirmLabel: 'Excluir' }))) return;
    try { await deletePhoto(photo); onChanged(); onClose(); }
    catch (err: any) { toast.error(err?.message || 'Não foi possível excluir.'); }
  };

  return (
    <Modal
      open onClose={onClose} size="lg" title="Foto do reparo"
      description={[step?.title, photo.createdByName, new Date(photo.createdAt).toLocaleString('pt-BR')].filter(Boolean).join(' · ')}
      footer={
        <>
          {canEdit && <Button variant="danger" icon={<Trash2 size={14} />} onClick={remove} className="mr-auto">Excluir</Button>}
          <Button variant="secondary" onClick={onClose}>Fechar</Button>
        </>
      }
    >
      <div className="flex min-h-[200px] items-center justify-center overflow-hidden rounded-lg bg-surface-2">
        {url ? <img src={url} alt={photo.caption || 'Foto do reparo'} className="max-h-[60vh] w-auto max-w-full object-contain" />
          : failed ? <p className="p-6 text-sm text-red-600">Não foi possível carregar a foto.</p>
          : photo.thumb ? <img src={photo.thumb} alt="" className="max-h-[60vh] w-auto max-w-full object-contain opacity-60" />
          : <p className="p-6 text-sm text-muted">Carregando…</p>}
      </div>
      {canEdit ? (
        <div className="mt-4 space-y-3">
          <Field label="Legenda">
            {(p) => <Input {...p} value={caption} maxLength={120} onChange={(e) => setCaption(e.target.value)}
              onBlur={() => { if (caption !== (photo.caption ?? '')) void save({ caption }); }} placeholder="Ex.: placa da fonte após a troca" />}
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={photo.visibleToClient} onChange={(e) => void save({ visibleToClient: e.target.checked })} />
            Mostrar ao cliente no acompanhamento
          </label>
        </div>
      ) : photo.caption ? <p className="mt-3 text-sm text-ink-2">{photo.caption}</p> : null}
    </Modal>
  );
};

/** Galeria de fotos da OS: tudo que foi fotografado, com o que o cliente pode ver. */
export const PhotoGallery = ({
  orderId, photos: allPhotos, steps, canWork, onChanged,
}: { orderId: string; photos: RepairPhoto[]; steps: RepairStep[]; canWork: boolean; onChanged: () => void }) => {
  // Aqui só as fotos do reparo; as de entrada e saída têm painel próprio.
  const photos = allPhotos.filter((p) => p.kind === 'repair');
  const [stepId, setStepId] = useState('');
  const [visible, setVisible] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const { busy, pick } = usePhotoUpload(orderId, allPhotos.length, onChanged);
  const opts = { stepId: stepId || undefined, visibleToClient: visible };
  const shown = photos.find((p) => p.id === openId) ?? null;
  const clientCount = photos.filter((p) => p.visibleToClient).length;

  return (
    <Card>
      <CardHeader
        title="Fotos do reparo"
        description={photos.length ? `${photos.length} foto(s) · ${clientCount} visível(is) ao cliente` : 'Registre o antes, o durante e o depois'}
        action={canWork && (
          <div className="flex gap-2">
            <Button size="sm" icon={<Camera size={14} />} loading={busy} onClick={() => cameraRef.current?.click()}>Tirar foto</Button>
            <Button size="sm" variant="secondary" icon={<ImagePlus size={14} />} disabled={busy} onClick={() => galleryRef.current?.click()}>Da galeria</Button>
          </div>
        )}
      />
      <CardBody className="space-y-4">
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden
          onChange={(e) => { void pick(e.target.files, opts); e.target.value = ''; }} />
        <input ref={galleryRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden
          onChange={(e) => { void pick(e.target.files, opts); e.target.value = ''; }} />

        {canWork && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Select aria-label="Etapa da próxima foto" value={stepId} onChange={(e) => setStepId(e.target.value)} className="w-full sm:w-72">
              <option value="">Sem etapa específica</option>
              {steps.map((s) => <option key={s.id} value={s.id}>{s.phase} — {s.title}</option>)}
            </Select>
            <label className="flex items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
              Mostrar ao cliente
            </label>
          </div>
        )}

        {photos.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-sm text-muted">Nenhuma foto ainda.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p) => (
              <li key={p.id}>
                <button
                  type="button" onClick={() => setOpenId(p.id)}
                  aria-label={`Abrir foto${p.caption ? `: ${p.caption}` : ''}`}
                  className="group relative block aspect-square w-full overflow-hidden rounded-lg border border-line bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                >
                  {p.thumb && <img src={p.thumb} alt={p.caption || 'Foto do reparo'} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />}
                  <span className={cn('absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full text-white shadow', p.visibleToClient ? 'bg-green-600' : 'bg-slate-700')}
                    title={p.visibleToClient ? 'Visível ao cliente' : 'Só interna'}>
                    {p.visibleToClient ? <Eye size={13} aria-label="Visível ao cliente" /> : <EyeOff size={13} aria-label="Só interna" />}
                  </span>
                  {p.caption && <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-2 py-1 text-left text-[11px] text-white">{p.caption}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <PhotoDialog photo={shown} steps={steps} canEdit={canWork} onClose={() => setOpenId(null)} onChanged={onChanged} />
    </Card>
  );
};
