import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { Client, ServiceOrder } from '../../types';
import type { SlaInfo } from '../../lib/sla';
import { StatusBadge } from '../ui';
import { SlaBadge } from '../sla/SlaBadge';
import { BillingReturnBadge } from '../billing/BillingReturnBanner';

interface Props {
  orders: ServiceOrder[];
  clients: Client[];
  sla: Record<string, SlaInfo | undefined>;
  onOpen: (order: ServiceOrder) => void;
}

const dateOf = (o: ServiceOrder) => new Date(o.entryDate).toLocaleDateString();

/**
 * Lista de OS. No computador é tabela; no celular vira cartões, porque uma tabela de 6 colunas não cabe em 390 px
 * e escondia justamente a situação da OS. As duas versões ficam no HTML e o CSS escolhe qual mostrar.
 */
export const OrderList = ({ orders, clients, sla, onOpen }: Props) => {
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name || 'Desconhecido';
  return (
    <>
      {/* celular */}
      <ul className="space-y-3 md:hidden" aria-label="Ordens de serviço">
        {orders.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              onClick={() => onOpen(o)}
              className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-4 text-left shadow-sm active:bg-surface-2"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-ink-2">{o.id}</span>
                  <span className="text-xs text-muted">{dateOf(o)}</span>
                </span>
                <span className="mt-1 block truncate font-semibold text-ink">{o.model}</span>
                <span className="block truncate text-sm text-ink-2">{clientName(o.clientId)}</span>
                <span className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={o.status} />
                  <BillingReturnBadge orderId={o.id} />
                  <SlaBadge sla={sla[o.id]} />
                </span>
              </span>
              <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
            </button>
          </li>
        ))}
      </ul>

      {/* computador */}
      <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface shadow-sm md:block">
        <table className="w-full text-left">
          <thead className="border-b border-line bg-surface-2">
            <tr>
              {['Nº OS', 'Cliente', 'Equipamento', 'Data Entrada', 'Status', ''].map((h, i) => (
                <th key={i} scope="col" className="p-3 text-sm font-semibold text-ink-2 md:p-4">{h || <span className="sr-only">Ações</span>}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => (
              <tr key={o.id} onClick={() => onOpen(o)} className="cursor-pointer transition-colors hover:bg-surface-2">
                <td className="whitespace-nowrap p-3 font-mono text-sm font-medium text-ink md:p-4">{o.id}</td>
                <td className="p-3 text-sm text-ink-2 md:p-4">{clientName(o.clientId)}</td>
                <td className="p-3 text-ink-2 md:p-4">
                  <div className="text-sm font-medium text-ink">{o.model}</div>
                  <div className="font-mono text-xs text-muted">{o.serialNumber}</div>
                </td>
                <td className="p-3 text-sm text-ink-2 md:p-4">{dateOf(o)}</td>
                <td className="p-3 md:p-4">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={o.status} />
                    <BillingReturnBadge orderId={o.id} />
                    <SlaBadge sla={sla[o.id]} />
                  </span>
                </td>
                <td className="p-3 text-right md:p-4">
                  <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(o); }} className="text-sm font-medium text-brand-700 hover:text-brand-800">
                    Detalhes
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};
