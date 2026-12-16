import type { Client, Part, ServiceOrder } from '../types';

/** Busca global (Ctrl+K): páginas, OS, clientes e peças numa lista só. */
export type HitGroup = 'Ir para' | 'Ordens de serviço' | 'Clientes' | 'Peças';

export interface SearchHit {
  key: string;
  group: HitGroup;
  title: string;
  subtitle?: string;
  to: string;
}

export interface PageLink { to: string; label: string }

export interface SearchInput {
  term: string;
  pages: PageLink[];
  orders: ServiceOrder[];
  clients: Client[];
  parts: Part[];
  /** Quem só vê estoque (almoxarife) não busca OS nem clientes. */
  canDocs: boolean;
  canParts: boolean;
  /** Máximo por grupo. */
  limit?: number;
}

/** Minúsculas e sem acentos, para "orcamento" achar "Orçamento". */
export const normalize = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const digits = (s: string) => s.replace(/\D/g, '');

const matches = (haystack: string, words: string[]) => words.every((w) => haystack.includes(w));

export const searchAll = ({ term, pages, orders, clients, parts, canDocs, canParts, limit = 6 }: SearchInput): SearchHit[] => {
  const words = normalize(term).split(/\s+/).filter(Boolean);
  const hits: SearchHit[] = [];

  const pageHits = pages.filter((p) => !words.length || matches(normalize(p.label), words)).slice(0, words.length ? limit : 8);
  pageHits.forEach((p) => hits.push({ key: `p:${p.to}`, group: 'Ir para', title: p.label, to: p.to }));
  if (!words.length) return hits; // sem texto: só os atalhos de página

  const clientName = new Map(clients.map((c) => [c.id, c.name]));

  if (canDocs) {
    orders
      .filter((o) => matches(normalize(`${o.id} ${clientName.get(o.clientId) ?? ''} ${o.model} ${o.serialNumber ?? ''}`), words))
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate))
      .slice(0, limit)
      .forEach((o) => hits.push({
        key: `o:${o.id}`, group: 'Ordens de serviço', title: `${o.id} · ${o.model}`,
        subtitle: [clientName.get(o.clientId), o.status].filter(Boolean).join(' · '), to: `/orders?filtro=todas&os=${encodeURIComponent(o.id)}`,
      }));

    clients
      .filter((c) => {
        const base = normalize(`${c.name} ${c.email ?? ''} ${c.document ?? ''} ${c.phone ?? ''}`);
        return matches(`${base} ${digits(c.document ?? '')} ${digits(c.phone ?? '')}`, words);
      })
      .slice(0, limit)
      .forEach((c) => hits.push({ key: `c:${c.id}`, group: 'Clientes', title: c.name, subtitle: [c.phone, c.email].filter(Boolean).join(' · '), to: `/clients?busca=${encodeURIComponent(c.name)}` }));
  }

  if (canParts) {
    parts
      .filter((p) => matches(normalize(`${p.name} ${p.code} ${p.skuManufacturer ?? ''} ${p.ncm ?? ''} ${p.location ?? ''} ${p.manufacturer ?? ''}`), words))
      .slice(0, limit)
      .forEach((p) => hits.push({ key: `s:${p.id}`, group: 'Peças', title: p.name, subtitle: [`SKU ${p.code}`, p.location, `${Number(p.quantity) || 0} em estoque`].filter(Boolean).join(' · '), to: `/inventory?peca=${encodeURIComponent(p.id)}` }));
  }
  return hits;
};
