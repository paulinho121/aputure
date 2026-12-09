import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { daysLeft, findApprovedBySerial, fmtDate, normalizeSerial } from '../../lib/warranty';
import type { ProductRegistration } from '../../types';

/**
 * Ao digitar o nº de série numa OS, mostra se o produto tem garantia aprovada.
 * Só informa: quem decide o tipo de serviço continua sendo o técnico.
 */
export const WarrantyHint = ({
  serial, onUseWarranty, isWarranty,
}: { serial: string; onUseWarranty?: () => void; isWarranty?: boolean }) => {
  const [reg, setReg] = useState<ProductRegistration | null>(null);
  const [checked, setChecked] = useState('');

  useEffect(() => {
    const norm = normalizeSerial(serial ?? '');
    if (norm.length < 3) { setReg(null); setChecked(''); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      findApprovedBySerial(serial).then((r) => { if (!cancelled) { setReg(r); setChecked(norm); } }).catch(() => { if (!cancelled) { setReg(null); setChecked(''); } });
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [serial]);

  if (!reg || checked !== normalizeSerial(serial ?? '')) return null;

  const left = reg.warrantyEnd ? daysLeft(reg.warrantyEnd) : -1;
  const active = left >= 0;

  return (
    <div className={`mt-1 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-xs ${active ? 'bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'}`} role="status">
      {active ? <ShieldCheck size={14} aria-hidden /> : <ShieldOff size={14} aria-hidden />}
      <span>
        {active ? `Em garantia até ${fmtDate(reg.warrantyEnd)} (${left} dia(s))` : `Garantia vencida em ${fmtDate(reg.warrantyEnd)}`}
        {` · ${reg.customerName} · compra ${fmtDate(reg.purchaseDate)}${reg.invoiceNumber ? ` · NF ${reg.invoiceNumber}` : ''}`}
      </span>
      {active && onUseWarranty && !isWarranty && (
        <button type="button" onClick={onUseWarranty} className="ml-auto rounded-md bg-green-700 px-2 py-1 font-semibold text-white hover:bg-green-800">Marcar como garantia</button>
      )}
    </div>
  );
};
