import React from 'react';
import { Clock } from 'lucide-react';
import { Badge } from '../ui';
import type { SlaInfo } from '../../lib/sla';

/** Selo de prazo: aparece só quando está vencendo ou atrasada (em dia não polui a lista). */
export const SlaBadge = ({ sla, className }: { sla?: SlaInfo; className?: string }) => {
  if (!sla || sla.level === 'ok') return null;
  return (
    <span className={className} title={`Na situação atual há ${sla.elapsedDays} ${sla.elapsedDays === 1 ? 'dia' : 'dias'} · prazo de ${sla.limitDays} ${sla.limitDays === 1 ? 'dia' : 'dias'}`}>
      <Badge tone={sla.level === 'late' ? 'danger' : 'warning'}><Clock size={12} aria-hidden /> {sla.label}</Badge>
    </span>
  );
};
