import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Package, Trash2 } from 'lucide-react';
import { Button } from '../ui';
import { cn } from '../../lib/cn';
import { isRealPhoto, partThumbUrl } from '../../lib/partPhotos';

/** Foto do produto (miniatura leve) ou um ícone quando ainda não há foto. */
export const PartThumb = ({ url, className, big }: { url?: string | null; className?: string; big?: boolean }) => {
  const [useFull, setUseFull] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setUseFull(false); setBroken(false); }, [url]);

  const src = big || useFull ? url : partThumbUrl(url);
  if (!isRealPhoto(url) || broken || !src) {
    return (
      <span className={cn('flex shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted', className)} aria-hidden>
        <Package size={big ? 32 : 18} />
      </span>
    );
  }
  return (
    <img
      src={src} alt="" loading="lazy" decoding="async"
      onError={() => (useFull || big ? setBroken(true) : setUseFull(true))} // sem miniatura: tenta a foto inteira
      className={cn('shrink-0 rounded-lg bg-surface-2 object-cover', className)}
    />
  );
};

/** Câmera pequena sobre a foto (no celular abre câmera ou galeria). */
export const PartPhotoOverlay = ({ onFile, busy, label }: { onFile: (file: File) => void; busy?: boolean; label: string }) => {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <button
        type="button" disabled={busy} onClick={() => ref.current?.click()} aria-label={label} title={label}
        className="absolute -bottom-1.5 -right-1.5 flex h-8 w-8 items-center justify-center rounded-full border border-line-strong bg-surface text-ink-2 shadow-md hover:text-brand-700 disabled:opacity-50"
      >
        <Camera size={15} aria-hidden />
      </button>
    </>
  );
};

/** Botões de câmera/galeria que entregam UM arquivo (a compressão acontece depois, no envio). */
export const PartPhotoActions = ({
  onFile, busy, hasPhoto, onRemove, size = 'sm',
}: { onFile: (file: File) => void; busy?: boolean; hasPhoto?: boolean; onRemove?: () => void; size?: 'sm' | 'md' | 'lg' }) => {
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) onFile(f);
    e.target.value = '';
  };
  const px = size === 'sm' ? 14 : 18;
  return (
    <div className="flex flex-wrap gap-2">
      <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={handle} />
      <input ref={gal} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden onChange={handle} />
      <Button size={size} icon={<Camera size={px} />} loading={busy} onClick={() => cam.current?.click()}>{hasPhoto ? 'Nova foto' : 'Tirar foto'}</Button>
      <Button size={size} variant="secondary" icon={<ImagePlus size={px} />} disabled={busy} onClick={() => gal.current?.click()}>Galeria</Button>
      {hasPhoto && onRemove && (
        <Button size={size} variant="ghost" icon={<Trash2 size={px} />} disabled={busy} onClick={onRemove}>Remover</Button>
      )}
    </div>
  );
};
