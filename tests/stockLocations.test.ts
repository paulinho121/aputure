import { describe, expect, it } from 'vitest';
import { areaOf, describeLocationFilter, indexLocations, matchesLocation, sortByLocation, AREA, SEM_LOCAL } from '../lib/stockLocations';
import { takeList } from '../lib/stockTake';
import type { Part } from '../types';

const part = (id: string, location: string, name = id) => ({ id, name, location, quantity: 1 }) as unknown as Part;
const parts = [
  part('a', 'A1-02'), part('b', 'A1-10'), part('c', 'A1-3'), part('d', 'A2-01'), part('e', 'B1-01'),
  part('f', ''), part('g', '  '), part('h', 'Gaveta 3'),
];

describe('filtro por local', () => {
  it('a área é o que vem antes do primeiro separador', () => {
    expect(areaOf('A1-02')).toBe('A1');
    expect(areaOf('b2/3')).toBe('b2');
    expect(areaOf('Gaveta 3')).toBe('Gaveta 3');
    expect(areaOf('  C4.07 ')).toBe('C4');
  });

  it('filtra por local exato, por área inteira, sem local e todos', () => {
    const ids = (f: string) => parts.filter((p) => matchesLocation(p, f)).map((p) => p.id);
    expect(ids('')).toHaveLength(parts.length);
    expect(ids('A1-02')).toEqual(['a']);
    expect(ids(AREA + 'A1')).toEqual(['a', 'b', 'c']);
    expect(ids(AREA + 'A')).toEqual([]); // área é por inteiro, não por prefixo de texto
    expect(ids(SEM_LOCAL)).toEqual(['f', 'g']); // vazio e só espaço contam como sem local
    expect(ids('Gaveta 3')).toEqual(['h']);
  });

  it('organiza em áreas (2+ locais) e "outros", com contagem, em ordem natural', () => {
    const idx = indexLocations(parts);
    expect(idx.semLocal).toBe(2);
    expect(idx.groups.map((g) => [g.area, g.count])).toEqual([['A1', 3]]);
    expect(idx.groups[0].locations.map((l) => l.value)).toEqual(['A1-02', 'A1-3', 'A1-10']);
    expect(idx.others.map((o) => o.value)).toEqual(['A2-01', 'B1-01', 'Gaveta 3']);
  });

  it('ordena para percorrer a prateleira: ordem natural, sem local por último', () => {
    expect(sortByLocation(parts).map((p) => p.id)).toEqual(['a', 'c', 'b', 'd', 'e', 'h', 'f', 'g']);
  });

  it('a contagem respeita o filtro de local (exato e por área)', () => {
    const t = (location: string) => takeList(parts, {}, { q: '', filter: 'all', location }).map((p) => p.id);
    expect(t('A1-10')).toEqual(['b']);
    expect(t(AREA + 'A1')).toEqual(['a', 'b', 'c']);
    expect(t(SEM_LOCAL)).toEqual(['f', 'g']);
  });

  it('descreve o filtro em português', () => {
    expect(describeLocationFilter('')).toBe('Todos os locais');
    expect(describeLocationFilter(SEM_LOCAL)).toBe('Peças sem local');
    expect(describeLocationFilter(AREA + 'A1')).toBe('Área A1');
    expect(describeLocationFilter('A1-02')).toBe('Local A1-02');
  });
});
