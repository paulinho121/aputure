import React, { useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button, Field, Input, Modal, Select, toast } from '../ui';
import {
  LABEL_SIZES, MAX_LABEL_COPIES, buildLabelDocument, clampCopies, labelQrUrl, labelSize, loadLabelSize, printLabelDocument, saveLabelSize,
  type LabelSize,
} from '../../lib/label';
import type { Client, ServiceOrder } from '../../types';

const dateBr = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR'); };

/** A etiqueta em si. Só estilos inline em mm: o mesmo HTML vai para a impressão. */
const Label = ({ order, client, size }: { order: ServiceOrder; client?: Pick<Client, 'name'>; size: LabelSize }) => {
  const pad = size.key === 'small' ? 1.6 : 2.4;
  // QR quadrado, sem passar de ~40% da largura: sobra espaço para o texto, que é o que se lê de longe.
  const qr = Math.min(size.heightMm - pad * 2, size.widthMm * 0.4);
  // O número da OS nunca pode ser cortado: a fonte encolhe até caber (~0,62 da altura da fonte por caractere em negrito).
  const room = size.widthMm - pad * 2 - pad - qr;
  const big = Math.min(size.key === 'large' ? 9 : 6, room / (Math.max(order.id.length, 8) * 0.62));
  const txt = size.key === 'small' ? 2.7 : size.key === 'medium' ? 3.1 : 4;
  const clip = { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } as const;
  return (
    <div
      data-label
      style={{ width: `${size.widthMm}mm`, height: `${size.heightMm}mm`, padding: `${pad}mm`, display: 'flex', gap: `${pad}mm`, alignItems: 'center', background: '#fff', color: '#000', fontFamily: 'Arial, Helvetica, sans-serif', boxSizing: 'border-box', overflow: 'hidden' }}
    >
      <QRCodeSVG value={labelQrUrl(window.location.origin, order.id)} level="M" size={256} marginSize={0} style={{ width: `${qr}mm`, height: `${qr}mm`, flex: 'none' }} />
      <div style={{ minWidth: 0, flex: 1, lineHeight: 1.2 }}>
        <div style={{ fontSize: `${big}mm`, fontWeight: 800, whiteSpace: 'nowrap' }}>{order.id}</div>
        <div style={{ fontSize: `${txt + 0.4}mm`, fontWeight: 700, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{order.model}</div>
        {client?.name && <div style={{ fontSize: `${txt}mm`, ...clip }}>{client.name}</div>}
        <div style={{ fontSize: `${txt - 0.3}mm`, color: '#333', ...clip }}>
          {dateBr(order.entryDate)}{order.serialNumber ? ` · S/N ${order.serialNumber}` : ''}
        </div>
      </div>
    </div>
  );
};

/** Prévia e impressão da etiqueta da OS (tamanho e cópias à escolha). */
export const LabelDialog = ({
  open, onClose, order, client,
}: { open: boolean; onClose: () => void; order: ServiceOrder; client?: Pick<Client, 'name'> }) => {
  const [size, setSize] = useState<LabelSize>(loadLabelSize);
  const [copies, setCopies] = useState(1);
  const holder = useRef<HTMLDivElement>(null);

  const print = () => {
    const html = holder.current?.querySelector('[data-label]')?.outerHTML;
    if (!html) return;
    try { printLabelDocument(buildLabelDocument(html, size, copies)); }
    catch (err: any) { toast.error(err?.message || 'Não consegui imprimir a etiqueta.'); }
  };

  return (
    <Modal
      open={open} onClose={onClose} title="Etiqueta da OS" description={`OS ${order.id}`} size="md"
      footer={<><Button variant="ghost" onClick={onClose}>Fechar</Button><Button icon={<Printer size={16} />} onClick={print}>Imprimir etiqueta</Button></>}
    >
      <div className="space-y-4">
        <div className="flex justify-center rounded-lg bg-surface-2 p-4">
          <div ref={holder} className="shadow-md ring-1 ring-line-strong"><Label order={order} client={client} size={size} /></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
          <Field label="Tamanho da etiqueta">
            {(f) => (
              <Select {...f} value={size.key} onChange={(e) => { const s = labelSize(e.target.value); setSize(s); saveLabelSize(s.key); }}>
                {LABEL_SIZES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Cópias">
            {(f) => <Input {...f} type="number" min={1} max={MAX_LABEL_COPIES} value={copies} onChange={(e) => setCopies(clampCopies(Number(e.target.value)))} />}
          </Field>
        </div>
        <p className="text-xs text-muted">
          O QR abre esta OS na Bancada (precisa de login da equipe). Na janela de impressão, escolha a impressora de etiquetas e deixe as margens em "Nenhuma".
        </p>
      </div>
    </Modal>
  );
};
