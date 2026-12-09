/** Redimensiona fotos no aparelho antes do envio (a câmera do celular gera 5–10 MB). */

export const FULL_MAX = 1600;
export const THUMB_MAX = 640;

/** Cabe a imagem numa caixa de `max` px no maior lado, sem ampliar. */
export const fitWithin = (width: number, height: number, max: number) => {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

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
  ctx.fillStyle = '#fff'; // PNG com transparência vira JPEG sem fundo preto
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(src, 0, 0, width, height);
  return canvas;
};

/** Devolve a foto reduzida (JPEG, Blob) e uma miniatura (data URL) para a tela e o rastreio. */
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
