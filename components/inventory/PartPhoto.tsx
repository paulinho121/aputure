import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ImagePlus, Maximize2, Package, Trash2, X } from 'lucide-react';
import { Button, IconButton } from '../ui';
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

/**
 * Foto grande da ficha do produto: ocupa a largura toda, mostra a imagem inteira (sem cortar) sobre um fundo
 * desfocado da própria foto, abre ampliada ao clicar e tem botão "Trocar foto" (ou "Adicionar foto" se não houver).
 */
export const PartHero = ({ url, name, onFile, busy }: { url?: string | null; name: string; onFile?: (file: File) => void; busy?: boolean }) => {
  const [broken, setBroken] = useState(false);
  const [zoom, setZoom] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => { setBroken(false); }, [url]);
  // Esc fecha só a foto ampliada. Dois <dialog> empilhados fechariam juntos (o navegador agrupa o Esc),
  // por isso a ampliação é uma camada comum dentro da ficha, e o Esc é tratado aqui.
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setZoom(false); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [zoom]);
  const has = isRealPhoto(url) && !broken;

  const picker = onFile && (
    <>
      <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      <button
        type="button" disabled={busy} onClick={() => input.current?.click()}
        aria-label={has ? 'Trocar a foto do produto' : 'Adicionar foto do produto'}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface/95 px-3 py-1.5 text-xs font-semibold text-ink shadow-md backdrop-blur transition-colors hover:text-brand-700 disabled:opacity-60',
          !has && 'px-4 py-2 text-sm',
        )}
      >
        <Camera size={has ? 14 : 16} aria-hidden /> {busy ? 'Enviando…' : has ? 'Trocar foto' : 'Adicionar foto'}
      </button>
    </>
  );

  if (!has) {
    return (
      <div className="flex h-52 flex-col items-center justify-center gap-3 border-b border-line bg-surface-2 text-muted">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-dashed border-line-strong bg-surface" aria-hidden><Package size={30} /></span>
        <p className="text-sm">Este produto ainda não tem foto</p>
        {picker}
      </div>
    );
  }
  return (
    <>
      <div ref={wrap} className="relative isolate overflow-hidden border-b border-line bg-surface-2">
        {/* Fundo: a mesma foto desfocada, para qualquer proporção ficar bonita sem cortar o produto. */}
        <img src={url!} alt="" aria-hidden className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-40 blur-2xl" />
        <button type="button" onClick={() => setZoom(true)} aria-label={`Ampliar a foto de ${name}`} className="group flex h-72 w-full cursor-zoom-in items-center justify-center p-5 sm:h-80">
          <img
            src={url!} alt={name} decoding="async" onError={() => setBroken(true)}
            className="max-h-full max-w-full rounded-xl object-contain shadow-lg ring-1 ring-black/5"
          />
        </button>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur"><Maximize2 size={12} aria-hidden /> Toque para ampliar</span>
          <span className="pointer-events-auto">{picker}</span>
        </div>
      </div>
      {zoom && createPortal(
        <div role="dialog" aria-modal="true" aria-label={`Foto ampliada de ${name}`} className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-black/80 p-4" onClick={() => setZoom(false)}>
          <img src={url!} alt={name} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
          <IconButton label="Fechar foto" size="sm" autoFocus className="absolute right-4 top-4 bg-surface/90 shadow-md" onClick={() => setZoom(false)}><X size={18} /></IconButton>
        </div>,
        wrap.current?.closest('dialog') ?? document.body,
      )}
    </>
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
