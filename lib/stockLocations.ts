import type { Part } from '../types';

/** Valores do filtro de local: '' (todos), SEM_LOCAL, `area:A1` (toda a área) ou o local exato (`A1-02`). */
export const SEM_LOCAL = '__sem_local__';
export const AREA = 'area:';

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
export const compareLocation = (a: string, b: string) => collator.compare(a, b);

const locOf = (p: Pick<Part, 'location'>) => (p.location || '').trim();

/** Área = parte antes do primeiro separador: "A1-02" → "A1"; "B2/3" → "B2". Sem separador, o próprio local. */
export const areaOf = (location: string): string => location.trim().split(/[-/_.]/)[0].trim();

export const matchesLocation = (p: Pick<Part, 'location'>, filter: string): boolean => {
  if (!filter) return true;
  const loc = locOf(p);
  if (filter === SEM_LOCAL) return loc === '';
  if (filter.startsWith(AREA)) return loc !== '' && areaOf(loc) === filter.slice(AREA.length);
  return loc === filter;
};

export interface LocationGroup { area: string; count: number; locations: { value: string; count: number }[] }
export interface LocationIndex { groups: LocationGroup[]; others: { value: string; count: number }[]; semLocal: number }

/** Organiza os locais em áreas (≥2 locais na mesma área) e "outros", com a quantidade de peças em cada um. */
export const indexLocations = (parts: Pick<Part, 'location'>[]): LocationIndex => {
  const byLoc = new Map<string, number>();
  let semLocal = 0;
  for (const p of parts) {
    const l = locOf(p);
    if (!l) semLocal++; else byLoc.set(l, (byLoc.get(l) ?? 0) + 1);
  }
  const byArea = new Map<string, { value: string; count: number }[]>();
  for (const [value, count] of byLoc) {
    const a = areaOf(value);
    byArea.set(a, [...(byArea.get(a) ?? []), { value, count }]);
  }
  const groups: LocationGroup[] = [];
  const others: { value: string; count: number }[] = [];
  for (const [area, locations] of byArea) {
    if (locations.length >= 2) groups.push({ area, count: locations.reduce((n, l) => n + l.count, 0), locations: locations.sort((x, y) => compareLocation(x.value, y.value)) });
    else others.push(...locations);
  }
  groups.sort((x, y) => compareLocation(x.area, y.area));
  others.sort((x, y) => compareLocation(x.value, y.value));
  return { groups, others, semLocal };
};

/** Percorrer a prateleira em ordem: local (natural: A1-2 antes de A1-10), depois nome. Sem local por último. */
export const sortByLocation = <T extends Pick<Part, 'location' | 'name'>>(parts: T[]): T[] =>
  [...parts].sort((a, b) => {
    const la = locOf(a), lb = locOf(b);
    if (!la !== !lb) return la ? -1 : 1;
    return compareLocation(la, lb) || compareLocation(a.name || '', b.name || '');
  });

export const describeLocationFilter = (filter: string): string =>
  !filter ? 'Todos os locais' : filter === SEM_LOCAL ? 'Peças sem local' : filter.startsWith(AREA) ? `Área ${filter.slice(AREA.length)}` : `Local ${filter}`;
