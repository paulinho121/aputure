import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';
import { Button } from '../ui';

/** Tamanho da imagem gravada (PNG pequeno: ~5–15 KB). */
export const PAD_WIDTH = 480;
export const PAD_HEIGHT = 180;
/** Traço mínimo para valer como assinatura (evita um toque sem querer). */
const MIN_LENGTH = 60; // comprimento total do traço (px da imagem)
const MIN_SPAN = 30; // e ele precisa se espalhar por pelo menos isto em largura ou altura

export interface SignaturePadHandle {
  /** PNG com fundo branco, ou null se ainda não há assinatura. */
  toPng: () => string | null;
  clear: () => void;
}

/** Quadro de assinatura: funciona com dedo, caneta e mouse (eventos de ponteiro). */
export const SignaturePad = forwardRef<SignaturePadHandle, { onChange?: (hasInk: boolean) => void; disabled?: boolean }>(
  ({ onChange, disabled }, ref) => {
    const canvas = useRef<HTMLCanvasElement>(null);
    const drawing = useRef(false);
    const last = useRef<{ x: number; y: number } | null>(null);
    const stats = useRef({ length: 0, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
    const [hasInk, setHasInk] = useState(false);

    const paintBackground = useCallback(() => {
      const ctx = canvas.current?.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, PAD_WIDTH, PAD_HEIGHT);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }, []);

    const reset = useCallback(() => {
      paintBackground();
      stats.current = { length: 0, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      last.current = null;
      drawing.current = false;
      setHasInk(false);
      onChange?.(false);
    }, [paintBackground, onChange]);

    useEffect(() => { paintBackground(); }, [paintBackground]);

    const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      // A tela pode mostrar o quadro em outro tamanho: converte para as coordenadas da imagem.
      return { x: ((e.clientX - r.left) / (r.width || PAD_WIDTH)) * PAD_WIDTH, y: ((e.clientY - r.top) / (r.height || PAD_HEIGHT)) * PAD_HEIGHT };
    };

    const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (disabled) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drawing.current = true;
      last.current = point(e);
    };

    const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!drawing.current || disabled) return;
      e.preventDefault();
      const ctx = e.currentTarget.getContext('2d');
      const p = point(e);
      const from = last.current ?? p;
      if (ctx) {
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      last.current = p;
      const s = stats.current;
      s.length += Math.hypot(p.x - from.x, p.y - from.y);
      s.minX = Math.min(s.minX, p.x); s.maxX = Math.max(s.maxX, p.x);
      s.minY = Math.min(s.minY, p.y); s.maxY = Math.max(s.maxY, p.y);
      const ink = s.length >= MIN_LENGTH && (s.maxX - s.minX >= MIN_SPAN || s.maxY - s.minY >= MIN_SPAN);
      if (ink !== hasInk) { setHasInk(ink); onChange?.(ink); }
    };

    const up = () => { drawing.current = false; last.current = null; };

    useImperativeHandle(ref, () => ({
      toPng: () => (hasInk ? canvas.current?.toDataURL('image/png') ?? null : null),
      clear: reset,
    }), [hasInk, reset]);

    return (
      <div>
        <canvas
          ref={canvas}
          width={PAD_WIDTH}
          height={PAD_HEIGHT}
          role="img"
          aria-label="Quadro de assinatura: desenhe com o dedo, a caneta ou o mouse"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={up}
          // touch-action: none evita rolar a página enquanto a pessoa assina no celular.
          style={{ touchAction: 'none' }}
          className="block h-auto w-full cursor-crosshair rounded-lg border-2 border-dashed border-line-strong bg-white"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-xs text-muted">{hasInk ? 'Assinatura registrada no quadro.' : 'Assine no quadro acima.'}</p>
          <Button type="button" size="sm" variant="ghost" icon={<Eraser size={14} />} onClick={reset} disabled={!hasInk || disabled}>Limpar</Button>
        </div>
      </div>
    );
  },
);
SignaturePad.displayName = 'SignaturePad';
