/**
 * Redimensiona e comprime fotos NO APARELHO antes do envio (a câmera do celular gera 3–10 MB).
 * O plano grátis do Supabase tem 1 GB de arquivos e 500 MB de banco, então cada foto é apertada
 * até caber num alvo de bytes: baixa a qualidade aos poucos e, se preciso, reduz a dimensão.
 */

export const FULL_MAX = 1600;
export const THUMB_MAX = 640;

/** Cabe a imagem numa caixa de `max` px no maior lado, sem ampliar. */
export const fitWithin = (width: number, height: number, max: number) => {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

// ---------- Metas de tamanho ----------
export interface ImagePreset {
  /** Maior lado inicial (px). */
  max: number;
  /** Tamanho que se tenta não passar (bytes). */
  targetBytes: number;
  /** Qualidade inicial e piso (0–1). */
  quality: number;
  minQuality: number;
  /** Menor dimensão a que se aceita chegar para caber no alvo. */
  minMax: number;
  /** Miniatura que vai para o banco (data URL): precisa ser minúscula. */
  thumbMax: number;
  thumbQuality: number;
}

/** A miniatura vai para o BANCO (500 MB no plano grátis): fica em ≈ 6 KB, no máximo. */
export const THUMB_TARGET_BYTES = 6_000;

/** Fotos de OS (entrada, saída e reparo): legíveis (nº de série, avarias), ~100–140 KB. */
export const ORDER_PHOTO: ImagePreset = { max: 1280, targetBytes: 140_000, quality: 0.72, minQuality: 0.5, minMax: 800, thumbMax: 240, thumbQuality: 0.55 };
/** Foto do produto no estoque: só para reconhecer a peça, ~40–60 KB. */
export const PART_PHOTO: ImagePreset = { max: 800, targetBytes: 60_000, quality: 0.72, minQuality: 0.5, minMax: 480, thumbMax: 160, thumbQuality: 0.55 };

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Próxima tentativa de compressão, ou `null` quando já serve (cabe no alvo) ou não dá para
 * reduzir mais. Primeiro baixa a qualidade até o piso; depois reduz a dimensão em 15 %.
 */
export const nextAttempt = (
  bytes: number, quality: number, max: number, p: ImagePreset,
): { quality: number; max: number } | null => {
  if (bytes <= p.targetBytes) return null;
  if (quality - 0.08 >= p.minQuality - 1e-9) return { quality: r2(quality - 0.08), max };
  const smaller = Math.round(max * 0.85);
  if (smaller < p.minMax) return null;
  return { quality: r2(p.minQuality + 0.08), max: smaller };
};

// ---------- Decodificação e desenho ----------
const decode = async (file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> => {
  if (typeof createImageBitmap === 'function') {
    try {
      // 'from-image' respeita a rotação gravada pela câmera (foto de celular em pé).
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch { /* cai para <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
};

const render = (src: CanvasImageSource, w: number, h: number, max: number) => {
  const { width, height } = fitWithin(w, h, max);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff'; // PNG com transparência não vira fundo preto
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(src, 0, 0, width, height);
  return canvas;
};

/** WebP (30 % menor que JPEG); navegadores que não codificam WebP devolvem PNG, aí usamos JPEG. */
const encode = async (canvas: HTMLCanvasElement, quality: number): Promise<{ blob: Blob; mime: 'image/webp' | 'image/jpeg' }> => {
  const toBlob = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
  const webp = await toBlob('image/webp');
  if (webp && webp.type === 'image/webp') return { blob: webp, mime: 'image/webp' };
  const jpeg = await toBlob('image/jpeg');
  if (!jpeg) throw new Error('Falha ao comprimir a imagem.');
  return { blob: jpeg, mime: 'image/jpeg' };
};

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('Falha ao ler a miniatura.'));
    fr.readAsDataURL(blob);
  });

const assertImage = (file: Blob) => {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && file.type !== '') {
    throw new Error('Formato não suportado. Envie uma foto JPG, PNG ou WebP.');
  }
};

export interface CompressedPhoto {
  full: Blob;
  /** Miniatura em data URL (vai para o banco; fica em poucos KB). */
  thumb: string;
  /** A mesma miniatura como arquivo (para quem a guarda no Storage em vez do banco). */
  thumbBlob: Blob;
  mime: 'image/webp' | 'image/jpeg';
  ext: 'webp' | 'jpg';
  width: number;
  height: number;
}

/** Comprime a foto até caber na meta do preset. Lança erro em português se não der para ler. */
export async function compressPhoto(file: Blob, preset: ImagePreset = ORDER_PHOTO): Promise<CompressedPhoto> {
  assertImage(file);
  let decoded;
  try {
    decoded = await decode(file);
  } catch {
    throw new Error('Não foi possível ler a imagem. Tente tirar a foto de novo.');
  }
  try {
    const squeeze = async (start: { quality: number; max: number }, p: ImagePreset) => {
      let { quality, max } = start;
      let best = await encode(render(decoded.source, decoded.width, decoded.height, max), quality);
      for (let i = 0; i < 10; i++) {
        const next = nextAttempt(best.blob.size, quality, max, p);
        if (!next) break;
        quality = next.quality;
        max = next.max;
        best = await encode(render(decoded.source, decoded.width, decoded.height, max), quality);
      }
      return { best, max };
    };
    const { best, max } = await squeeze({ quality: preset.quality, max: preset.max }, preset);
    const dims = fitWithin(decoded.width, decoded.height, max);
    // Miniatura: mesma ideia, com alvo bem menor e piso de 96 px.
    const { best: small } = await squeeze(
      { quality: preset.thumbQuality, max: preset.thumbMax },
      { ...preset, targetBytes: THUMB_TARGET_BYTES, quality: preset.thumbQuality, minQuality: 0.3, minMax: 96 },
    );
    return {
      full: best.blob,
      thumb: await blobToDataUrl(small.blob),
      thumbBlob: small.blob,
      mime: best.mime,
      ext: best.mime === 'image/webp' ? 'webp' : 'jpg',
      ...dims,
    };
  } finally {
    decoded.close();
  }
}

/** Mantido para documentos (nota fiscal da garantia): maior e mais nítido, sem meta de tamanho. */
export async function prepareImage(file: File, fullMax: number = FULL_MAX): Promise<{ full: Blob; thumb: string }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    throw new Error('Formato não suportado. Envie uma foto JPG, PNG ou WebP.');
  }
  let decoded;
  try {
    decoded = await decode(file);
  } catch {
    throw new Error('Não foi possível ler a imagem. Tente tirar a foto de novo.');
  }
  try {
    const big = render(decoded.source, decoded.width, decoded.height, fullMax);
    const small = render(decoded.source, decoded.width, decoded.height, THUMB_MAX);
    const full = await new Promise<Blob>((resolve, reject) =>
      big.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao comprimir a imagem.'))), 'image/jpeg', 0.82),
    );
    return { full, thumb: small.toDataURL('image/jpeg', 0.7) };
  } finally {
    decoded.close();
  }
}

/** "98 KB", "1,2 MB", "500 MB", "1 GB" para mostrar quanto espaço as fotos ocupam. */
export const formatBytes = (n: number): string => {
  const dec = (v: number) => v.toFixed(1).replace('.', ',').replace(/,0$/, '');
  if (n < 1024) return `${Math.max(0, Math.round(n))} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${dec(n / 1024 ** 2)} MB`;
  return `${dec(n / 1024 ** 3)} GB`;
};
