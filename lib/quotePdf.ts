/**
 * PDF do orçamento (o mesmo conteúdo da impressão), gerado como texto — não é print de tela.
 * O faturamento exige esse PDF em todo envio de orçamento: é com ele que o faturista confere
 * peças, serviço e dados do cliente antes de emitir a NF.
 */
import type { Client, Part, ServiceOrder } from '../types';
import { brl, orderBreakdown, sumItems } from './money';

/** Mesmo teto do servidor (api/faturamento.ts): o faturamento aceita até 4 MB. */
const MAX_PDF_BYTES = 3_000_000;

export interface TechnicianData { name: string; email: string; phone: string }

/** Técnico responsável que sai no rodapé do orçamento (mesma regra da tela de Orçamentos). */
export const technicianFor = (email?: string | null): TechnicianData =>
  email === 'assistenciatecnica@mcistore.com.br'
    ? { name: 'Pietro de Jesus Felix', email: 'assistenciatecnica@mcistore.com.br', phone: '11 2365-1756' }
    : { name: 'Jonathan Ferreira do Nascimento', email: 'jonathan@mcistore.com.br', phone: '11 97762-8661' };

export interface LogoData { dataUrl: string; width: number; height: number }

export interface QuotePdfInput {
  order: ServiceOrder;
  client?: Client;
  parts: Part[];
  technician: TechnicianData;
  /** Data de emissão (AAAA-MM-DD ou Date). Padrão: hoje. */
  issuedAt?: Date;
}

// Fontes padrão do PDF só têm Latin-1 + alguns símbolos do Windows: o resto vira "?" em vez de lixo.
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export const pdfSafe = (s: unknown): string =>
  Array.from(String(s ?? '').replace(/\r\n?/g, '\n')).map((c) => (/[\n\x20-\x7e\xa0-\xff]/.test(c) || CP1252_EXTRA.includes(c) ? c : '?')).join('');

export const quotePdfFileName = (orderId: string): string => `orcamento-${orderId.replace(/[^\w.-]+/g, '_')}.pdf`;

const bytesToBase64 = (buf: ArrayBuffer): string => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/** Altura (px) do logo embutido: o arquivo original é enorme (4837 px); 150 px já sai nítido a 14 mm no papel. */
const LOGO_PX = 150;

/** Logo da MCI para o cabeçalho, reduzido. Sem logo (falha de rede etc.) o PDF sai igual, só sem a imagem. */
export const loadLogo = async (url = '/mci-logo.png'): Promise<LogoData | null> => {
  try {
    const blob = await (await fetch(url)).blob();
    const src = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
    const img = await new Promise<HTMLImageElement>((ok, no) => {
      const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(new Error('logo')); im.src = src;
      setTimeout(() => no(new Error('timeout')), 3000);
    });
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const h = Math.min(LOGO_PX, img.naturalHeight), w = Math.round((img.naturalWidth / img.naturalHeight) * h);
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d'); if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
  } catch { return null; }
};

/** Gera o PDF do orçamento e devolve o nome do arquivo e o conteúdo em base64 (sem prefixo). */
export async function buildQuotePdf(input: QuotePdfInput, logo: LogoData | null = null): Promise<{ fileName: string; base64: string }> {
  const { order, client, parts, technician } = input;
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, H = 297, M = 14, R = W - M, CW = W - 2 * M;
  let y = M;

  const ink: [number, number, number] = [20, 24, 31];
  const muted: [number, number, number] = [100, 108, 120];
  const line: [number, number, number] = [200, 205, 212];
  const text = (s: unknown, x: number, yy: number, o: { size?: number; bold?: boolean; color?: [number, number, number]; align?: 'left' | 'right' | 'center'; width?: number } = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size ?? 10); doc.setTextColor(...(o.color ?? ink));
    const lines: string[] = o.width ? doc.splitTextToSize(pdfSafe(s), o.width) : [pdfSafe(s)];
    doc.text(lines, x, yy, { align: o.align ?? 'left' });
    return lines.length;
  };
  const lineH = (size: number) => size * 0.4;
  const need = (h: number) => { if (y + h > H - 25) { doc.addPage(); y = M; } };
  const rule = (yy: number, w = 0.2, c = line) => { doc.setDrawColor(...c); doc.setLineWidth(w); doc.line(M, yy, R, yy); };
  /** Caixa com título; devolve a altura usada. Cada linha pode quebrar. */
  const box = (x: number, top: number, w: number, rows: { t: string; bold?: boolean; size?: number; color?: [number, number, number] }[]) => {
    const inner = w - 8;
    let h = 6.5;
    const prepared = rows.map((r) => { doc.setFont('helvetica', r.bold ? 'bold' : 'normal'); doc.setFontSize(r.size ?? 10); const l: string[] = doc.splitTextToSize(pdfSafe(r.t), inner); h += l.length * lineH(r.size ?? 10) + 1.1; return { ...r, l }; });
    doc.setDrawColor(...line); doc.setLineWidth(0.2); doc.roundedRect(x, top, w, h, 1.5, 1.5);
    let ty = top + 5;
    for (const r of prepared) { doc.setFont('helvetica', r.bold ? 'bold' : 'normal'); doc.setFontSize(r.size ?? 10); doc.setTextColor(...(r.color ?? ink)); doc.text(r.l, x + 4, ty); ty += r.l.length * lineH(r.size ?? 10) + 1.1; }
    return h;
  };
  const section = (title: string) => { need(14); text(title.toUpperCase(), M, y, { size: 8.5, bold: true, color: muted }); y += 3; };

  // ---- Cabeçalho
  let tx = M;
  if (logo) { const lh = 14, lw = (logo.width / logo.height) * lh; try { doc.addImage(logo.dataUrl, 'PNG', M, y - 2, lw, lh); tx = M + lw + 4; } catch { /* sem logo */ } }
  text('ASSISTÊNCIA TÉCNICA', tx, y + 5, { size: 16, bold: true });
  text('Aputure • Amaran • Cream Source • Astera', tx, y + 10, { size: 8.5, color: muted });
  text('ORÇAMENTO', R, y + 3, { size: 14, bold: true, align: 'right' });
  text(`#${order.id}`, R, y + 8, { size: 9.5, color: muted, align: 'right' });
  text((input.issuedAt ?? new Date()).toLocaleDateString('pt-BR'), R, y + 12.5, { size: 9, color: muted, align: 'right' });
  y += 17; rule(y); y += 6;

  // ---- Prestador e cliente
  const half = (CW - 6) / 2;
  section('Prestador de serviço'); const yTitle = y - 3;
  text('DADOS DO CLIENTE', M + half + 6, yTitle, { size: 8.5, bold: true, color: muted });
  const h1 = box(M, y, half, [
    { t: 'Multi Comercial Importadora', bold: true, size: 11 }, { t: 'CNPJ: 05.502.390/0003-83' },
    { t: 'Av. Imperatriz Leopoldina, 1718 - Vila Leopoldina' }, { t: 'São Paulo-SP, 05305-003' }, { t: '2° andar' },
  ]);
  const h2 = box(M + half + 6, y, half, [
    { t: client?.name || 'Cliente não identificado', bold: true, size: 11 },
    ...(client?.document ? [{ t: client.document }] : []), ...(client?.email ? [{ t: client.email }] : []), ...(client?.phone ? [{ t: client.phone }] : []),
    ...(client?.address ? [{ t: client.address, size: 8.5, color: muted }] : []),
  ]);
  y += Math.max(h1, h2) + 5;

  // ---- Equipamento
  need(30); section('Equipamento');
  const acc = Array.isArray(order.accessories) ? order.accessories.join(', ') : '';
  y += box(M, y, CW, [
    { t: `${order.model}${order.serviceType === 'Warranty' ? '  (Garantia)' : ''}`, bold: true, size: 11 },
    { t: `Série: ${order.serialNumber || 'N/A'}` },
    ...(order.faultDescription ? [{ t: `Defeito relatado: ${order.faultDescription}`, size: 9.5 }] : []),
    ...(acc ? [{ t: `Acessórios: ${acc}`, size: 8.5, color: muted }] : []),
  ]) + 5;

  if (order.technicalReport) { need(24); section('Relatório técnico'); y += box(M, y, CW, [{ t: order.technicalReport, size: 9.5 }]) + 5; }

  // ---- Itens
  need(30); section('Peças e serviços'); y += 1;
  const cCode = M, cDesc = M + 28, cQty = R - 58, cUnit = R - 28, cTot = R;
  const head = () => {
    text('Código', cCode, y + 3, { size: 9, bold: true, color: muted }); text('Descrição', cDesc, y + 3, { size: 9, bold: true, color: muted });
    text('Qtd', cQty, y + 3, { size: 9, bold: true, color: muted, align: 'right' }); text('Unitário', cUnit, y + 3, { size: 9, bold: true, color: muted, align: 'right' }); text('Total', cTot, y + 3, { size: 9, bold: true, color: muted, align: 'right' });
    y += 5; rule(y, 0.5, ink); y += 1;
  };
  head();
  const row = (code: string, desc: string, qty: string, unit: string, total: string, o: { italic?: boolean } = {}) => {
    doc.setFontSize(9.5); doc.setFont('helvetica', 'normal');
    const dl: string[] = doc.splitTextToSize(pdfSafe(desc), cQty - cDesc - 12);
    const h = Math.max(dl.length * 4 + 2, 6.5);
    if (y + h > H - 25) { doc.addPage(); y = M; head(); }
    text(code || '-', cCode, y + 4.5, { size: 8.5, color: muted, width: 26 });
    doc.setTextColor(...(o.italic ? muted : ink)); doc.setFontSize(9.5); doc.text(dl, cDesc, y + 4.5);
    if (qty) text(qty, cQty, y + 4.5, { size: 9.5, align: 'right' });
    if (unit) text(unit, cUnit, y + 4.5, { size: 9.5, align: 'right' });
    if (total) text(total, cTot, y + 4.5, { size: 9.5, bold: true, align: 'right' });
    y += h; rule(y);
  };
  for (const it of order.items ?? []) {
    const p = parts.find((x) => x.id === it.partId);
    row(p?.code ?? '', p?.name ?? 'Item diverso', String(it.quantity), brl(it.unitPrice), brl(it.unitPrice * it.quantity));
  }
  if (order.laborCost > 0) {
    if (order.laborDescription) row('', order.laborDescription, '', '', '', { italic: true });
    row('', 'Mão de obra especializada', '1', brl(order.laborCost), brl(order.laborCost));
  }
  if ((order.shippingCost || 0) > 0 || order.shippingMethod) row('', `Frete: ${order.shippingMethod || 'Envio'}`, '1', brl(order.shippingCost || 0), brl(order.shippingCost || 0));

  // ---- Totais
  const b = orderBreakdown(order);
  const tot = (label: string, value: string, o: { bold?: boolean; size?: number; red?: boolean } = {}) => {
    need(8); const c = o.red ? ([200, 60, 60] as [number, number, number]) : ink;
    text(label, cUnit + 2, y + 4, { size: o.size ?? 9.5, bold: o.bold, color: o.red ? c : muted, align: 'right' }); text(value, cTot, y + 4, { size: o.size ?? 9.5, bold: o.bold, color: c, align: 'right' }); y += (o.size ?? 9.5) > 10 ? 7.5 : 5;
  };
  y += 2;
  tot('Subtotal peças', brl(sumItems(order.items)));
  if (order.discount > 0) tot(`Desconto ${order.discount}% (sobre peças)`, `- ${brl(b.discountAmount)}`, { red: true });
  if (order.laborCost > 0) tot('Mão de obra', brl(order.laborCost));
  if ((order.shippingCost || 0) > 0) tot(`Frete (${order.shippingMethod || 'Envio'})`, brl(order.shippingCost || 0));
  need(14); rule(y + 1, 0.6, ink); y += 2;
  tot('TOTAL', brl(order.serviceType === 'Warranty' ? 0 : b.total), { bold: true, size: 12 });
  if (order.paymentMethod) tot('Forma de pagamento', order.paymentMethod);

  // ---- Condições e assinatura
  need(30); y += 5; rule(y); y += 5;
  text('Condições: Validade deste orçamento é de 10 dias.', M, y, { size: 8, color: muted, width: 85 });
  text('Toda manutenção e peças possuem garantia de 1 ano, exceto por mau uso.', M, y + 4.5, { size: 8, color: muted, width: 85 });
  doc.setDrawColor(...ink); doc.setLineWidth(0.2); doc.line(R - 75, y + 10, R, y + 10);
  text('Assinatura do responsável', R - 37.5, y + 14.5, { size: 9, color: muted, align: 'center' });

  // ---- Rodapé em todas as páginas
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...line); doc.setLineWidth(0.2); doc.line(M, H - 22, R, H - 22);
    text('Técnico responsável', M, H - 17, { size: 8, color: muted });
    text(technician.name, M, H - 12.5, { size: 10, bold: true });
    text(`${technician.email}   |   ${technician.phone}`, R, H - 12.5, { size: 9, align: 'right' });
    text('MCI Assistência Técnica • www.mci.tv', M, H - 7, { size: 7.5, color: muted });
    text(`Página ${i} de ${pages}`, R, H - 7, { size: 7.5, color: muted, align: 'right' });
  }

  const out = doc.output('arraybuffer');
  // Rede de segurança: se por qualquer motivo passar do limite do faturamento, refaz sem o logo.
  if (logo && out.byteLength > MAX_PDF_BYTES * 0.8) return buildQuotePdf(input, null);
  return { fileName: quotePdfFileName(order.id), base64: bytesToBase64(out) };
}
