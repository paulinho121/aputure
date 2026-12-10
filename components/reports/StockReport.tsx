import React, { useMemo } from 'react';
import { AlertTriangle, Boxes, PackageX, Wallet } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, Stat } from '../ui';
import { BarList, DataTable, ExportButton, Note } from './Common';
import { brl } from '../../lib/money';
import { COVER_ALERT_DAYS, STALE_DAYS, stockReport, type Period } from '../../lib/reports';
import type { Part, StockMovement } from '../../types';

const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : 'nunca');

export const StockReportView = ({ parts, movements, period }: { parts: Part[]; movements: StockMovement[]; period: Period }) => {
  const r = useMemo(() => stockReport(parts, movements, period), [parts, movements, period]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Valor em estoque" value={brl(r.value)} icon={<Wallet size={20} />} hint={`${r.units} unidades · ${r.skus} itens (a preço de venda)`} />
        <Stat label="Consumido no período" value={`${r.consumedUnits} un.`} icon={<Boxes size={20} />} tone="blue" hint={`≈ ${brl(r.consumedValue)} a preço de venda`} />
        <Stat label="Repor / atenção" value={r.reorder.length} icon={<AlertTriangle size={20} />} tone="amber" hint={`${r.zero.length} item(ns) zerado(s)`} />
        <Stat label="Perdas por ajuste" value={`${r.adjustments.lostUnits} un.`} icon={<PackageX size={20} />} tone="red" hint={`${brl(r.adjustments.lostValue)} · ${r.adjustments.count} ajuste(s)`} />
      </div>

      <Card>
        <CardHeader title="O que repor" description={`Abaixo do mínimo ou com estoque para ${COVER_ALERT_DAYS} dias ou menos no ritmo do período. Sugestão: chegar a 2× o mínimo ou 45 dias de consumo (o maior).`}
          action={<ExportButton filename="estoque-reposicao" headers={['SKU interno', 'SKU fabricante', 'NCM', 'Peça', 'Saldo', 'Mínimo', 'Consumo no período', 'Cobertura (dias)', 'Sugestão de compra', 'Local']}
            rows={r.reorder.map((l) => [l.part.code, l.part.skuManufacturer ?? '', l.part.ncm ?? '', l.part.name, l.part.quantity, l.part.minStock, l.consumed, l.coverDays ?? '', l.suggested, l.part.location])} />} />
        <CardBody>
          <DataTable empty="Nenhuma peça precisa de reposição agora."
            columns={[{ label: 'Peça' }, { label: 'Saldo', align: 'right' }, { label: 'Mínimo', align: 'right' }, { label: 'Cobertura', align: 'right' }, { label: 'Sugestão', align: 'right' }]}
            rows={r.reorder.slice(0, 50).map((l) => [
              <div key="n"><p className="font-medium text-ink">{l.part.name}</p><p className="font-mono text-xs text-muted">{l.part.code}{l.part.location ? ` · ${l.part.location}` : ''}</p></div>,
              <Badge key="q" tone={l.part.quantity <= 0 ? 'danger' : 'warning'}>{l.part.quantity}</Badge>,
              l.part.minStock,
              l.coverDays === null ? '—' : `${l.coverDays} d`,
              <b key="s">{l.suggested}</b>,
            ])} />
          {r.reorder.length > 50 && <p className="mt-2 text-xs text-muted">Mostrando 50 de {r.reorder.length}; a planilha traz todas.</p>}
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Mais consumidas" description="Saídas por OS e vendas, já descontadas as devoluções."
            action={<ExportButton filename="estoque-consumo" headers={['SKU interno', 'SKU fabricante', 'NCM', 'Peça', 'Consumo', 'Saldo']} rows={r.top.map((l) => [l.part.code, l.part.skuManufacturer ?? '', l.part.ncm ?? '', l.part.name, l.consumed, l.part.quantity])} />} />
          <CardBody>{r.top.length === 0 ? <p className="py-6 text-center text-sm text-muted">Sem consumo no período.</p>
            : <BarList items={r.top.slice(0, 10).map((l) => ({ label: `${l.part.name} (${l.part.code})`, value: l.consumed }))} format={(n) => `${n} un.`} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Valor por categoria" description="Quanto do capital está parado em cada grupo." />
          <CardBody><BarList items={r.byCategory.slice(0, 10).map((c) => ({ label: c.name, value: c.value }))} format={brl} /></CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title={`Sem saída há ${STALE_DAYS}+ dias`} description="Capital parado: peças com saldo que não foram usadas nem vendidas."
          action={<ExportButton filename="estoque-parado" headers={['SKU interno', 'SKU fabricante', 'NCM', 'Peça', 'Saldo', 'Valor parado', 'Última saída']}
            rows={r.stale.map((s) => [s.part.code, s.part.skuManufacturer ?? '', s.part.ncm ?? '', s.part.name, s.part.quantity, s.part.quantity * s.part.price, fmtDay(s.lastOut)])} />} />
        <CardBody className="space-y-3">
          {!r.staleReliable && <Note>O extrato de estoque só tem dados desde {fmtDay(r.historySince)} — menos de {STALE_DAYS} dias. A lista abaixo ainda pode incluir peças usadas antes disso.</Note>}
          <DataTable empty="Nenhuma peça parada."
            columns={[{ label: 'Peça' }, { label: 'Saldo', align: 'right' }, { label: 'Valor parado', align: 'right' }, { label: 'Última saída' }]}
            rows={r.stale.slice(0, 30).map((s) => [`${s.part.name} (${s.part.code})`, s.part.quantity, brl(s.part.quantity * s.part.price), fmtDay(s.lastOut)])} />
        </CardBody>
      </Card>
    </div>
  );
};
