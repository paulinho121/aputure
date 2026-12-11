/**
 * Etiqueta da OS para colar no equipamento: QR que abre a OS na bancada (link interno, pede login),
 * número da OS, modelo, cliente e data. Imprime numa página do tamanho da etiqueta (impressora térmica ou comum).
 * O QR NUNCA leva o link de rastreio do cliente: a etiqueta fica à vista no balcão.
 */
export type LabelSizeKey = 'small' | 'medium' | 'large';

export interface LabelSize { key: LabelSizeKey; label: string; widthMm: number; heightMm: number }

export const LABEL_SIZES: LabelSize[] = [
  { key: 'small', label: 'Pequena — 50 × 30 mm', widthMm: 50, heightMm: 30 },
  { key: 'medium', label: 'Média — 62 × 40 mm', widthMm: 62, heightMm: 40 },
  { key: 'large', label: 'Grande — 100 × 50 mm', widthMm: 100, heightMm: 50 },
];

export const MAX_LABEL_COPIES = 6;
const SIZE_STORAGE = 'mci-label-size';

export const labelSize = (key: string | null | undefined): LabelSize => LABEL_SIZES.find((s) => s.key === key) ?? LABEL_SIZES[1];

export const loadLabelSize = (): LabelSize => {
  try { return labelSize(localStorage.getItem(SIZE_STORAGE)); } catch { return LABEL_SIZES[1]; }
};
export const saveLabelSize = (key: LabelSizeKey) => { try { localStorage.setItem(SIZE_STORAGE, key); } catch { /* sem armazenamento */ } };

/** Endereço que o QR abre: a OS na bancada. */
export const labelQrUrl = (origin: string, orderId: string) => `${origin}/#/bench?os=${encodeURIComponent(orderId)}`;

export const clampCopies = (n: number) => Math.min(MAX_LABEL_COPIES, Math.max(1, Math.floor(Number.isFinite(n) ? n : 1)));

/** Documento HTML que vai para a impressora: uma etiqueta por página, no tamanho exato. */
export const buildLabelDocument = (labelHtml: string, size: LabelSize, copies: number): string => {
  const n = clampCopies(copies);
  const pages = Array.from({ length: n }, (_, i) => `<div class="page"${i < n - 1 ? ' style="page-break-after:always"' : ''}>${labelHtml}</div>`).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiqueta</title><style>`
    + `@page{size:${size.widthMm}mm ${size.heightMm}mm;margin:0}`
    + `html,body{margin:0;padding:0;background:#fff}`
    + `.page{width:${size.widthMm}mm;height:${size.heightMm}mm;overflow:hidden}`
    + `*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}`
    + `</style></head><body>${pages}</body></html>`;
};

/** Imprime sem abrir janela nova (não é barrado por bloqueador de pop-up): usa um iframe escondido. */
export const printLabelDocument = (html: string): void => {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const cleanup = () => { window.setTimeout(() => frame.remove(), 1000); };
  const win = frame.contentWindow;
  const doc = frame.contentDocument ?? win?.document;
  if (!win || !doc) { frame.remove(); throw new Error('Não consegui preparar a impressão.'); }
  doc.open(); doc.write(html); doc.close();
  win.addEventListener('afterprint', cleanup);
  // Dá um instante para o QR (SVG) ser desenhado antes de abrir a impressão.
  window.setTimeout(() => { try { win.focus(); win.print(); } finally { window.setTimeout(() => frame.remove(), 60_000); } }, 150);
};
