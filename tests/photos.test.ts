// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from './fakeSupabase';
import { formatBytes, nextAttempt, ORDER_PHOTO, PART_PHOTO } from '../lib/image';
import { isRealPhoto, partPhotoPath, partThumbUrl } from '../lib/partPhotos';
import { countByKind, photoLimitMessage, photoFromRow, MAX_PHOTOS_PER_KIND, MAX_PHOTOS_PER_ORDER } from '../lib/photos';
import { divergences, isDiff, loadDraft, locationsOf, matchesQuery, parseCount, saveDraft, takeList, takeProgress } from '../lib/stockTake';
import { filesTotal, usageFromJson, usageTone, FREE_DB_BYTES } from '../lib/storageUsage';
import type { Part } from '../types';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));

const part = (o: Partial<Part>): Part => ({ id: 'p', name: 'Fonte 24V', code: 'FNT-24', category: 'Geral', quantity: 5, minStock: 1, price: 10, location: 'A1', imageUrl: '', manufacturer: 'Aputure', unitsPerPackage: 1, ...o } as Part);

describe('compressão: alvo de tamanho', () => {
  it('foto que já cabe no alvo não é refeita', () => {
    expect(nextAttempt(100_000, 0.72, 1280, ORDER_PHOTO)).toBeNull();
    expect(nextAttempt(ORDER_PHOTO.targetBytes, 0.72, 1280, ORDER_PHOTO)).toBeNull();
  });
  it('maior que o alvo: primeiro baixa a qualidade', () => {
    expect(nextAttempt(300_000, 0.72, 1280, ORDER_PHOTO)).toEqual({ quality: 0.64, max: 1280 });
  });
  it('no piso de qualidade, reduz a dimensão em 15 % e recomeça', () => {
    const n = nextAttempt(300_000, 0.5, 1280, ORDER_PHOTO)!;
    expect(n.max).toBe(1088);
    expect(n.quality).toBeGreaterThan(0.5);
  });
  it('não reduz abaixo do mínimo: aceita o resultado', () => {
    expect(nextAttempt(300_000, 0.5, 900, ORDER_PHOTO)).toBeNull(); // 900 × 0,85 = 765 < 800
  });
  it('converge: a sequência termina e a peça é mais agressiva que a OS', () => {
    let q: number = PART_PHOTO.quality, max: number = PART_PHOTO.max, steps = 0;
    for (let n = nextAttempt(900_000, q, max, PART_PHOTO); n && steps < 50; n = nextAttempt(900_000, q, max, PART_PHOTO)) { q = n.quality; max = n.max; steps++; }
    expect(steps).toBeLessThan(20);
    expect(PART_PHOTO.targetBytes).toBeLessThan(ORDER_PHOTO.targetBytes);
    expect(PART_PHOTO.thumbMax).toBeLessThan(ORDER_PHOTO.thumbMax);
  });
  it('formata tamanhos', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(98_000)).toBe('96 KB');
    expect(formatBytes(1_500_000)).toBe('1,4 MB');
    expect(formatBytes(500 * 1024 * 1024)).toBe('500 MB');
    expect(formatBytes(1024 ** 3)).toBe('1 GB');
  });
});

describe('foto do produto no estoque', () => {
  const url = 'https://x.supabase.co/storage/v1/object/public/part-photos/p1/abc.webp';
  it('ignora as imagens de teste antigas (picsum)', () => {
    expect(isRealPhoto('https://picsum.photos/200')).toBe(false);
    expect(isRealPhoto('')).toBe(false);
    expect(isRealPhoto(url)).toBe(true);
  });
  it('miniatura e caminho derivam do endereço público', () => {
    expect(partThumbUrl(url)).toBe('https://x.supabase.co/storage/v1/object/public/part-photos/p1/abc_t.webp');
    expect(partPhotoPath(url)).toBe('p1/abc.webp');
    expect(partThumbUrl('https://outro.com/foto.jpg')).toBe('https://outro.com/foto.jpg'); // de fora: usa como está
    expect(partPhotoPath('https://outro.com/foto.jpg')).toBeNull(); // nunca apaga o que não é nosso
    expect(partThumbUrl('https://picsum.photos/200')).toBeUndefined();
  });
});

describe('fotos da OS: tipos e limites', () => {
  const ph = (kind: string, n: number) => Array.from({ length: n }, () => ({ kind })) as any[];
  it('mapeia o tipo (padrão: reparo, para fotos antigas)', () => {
    expect(photoFromRow({ id: 'a', order_id: 'OS-1', path: 'p', created_at: 'd' }).kind).toBe('repair');
    expect(photoFromRow({ id: 'a', order_id: 'OS-1', path: 'p', kind: 'entry', created_at: 'd' }).kind).toBe('entry');
  });
  it('conta por tipo e barra acima dos limites', () => {
    expect(countByKind([...ph('entry', 2), ...ph('exit', 1), ...ph('repair', 4)])).toEqual({ repair: 4, entry: 2, exit: 1 });
    expect(photoLimitMessage(ph('entry', MAX_PHOTOS_PER_KIND - 1), 'entry', 1)).toBeNull();
    expect(photoLimitMessage(ph('entry', MAX_PHOTOS_PER_KIND), 'entry', 1)).toMatch(/entrada/);
    expect(photoLimitMessage(ph('repair', MAX_PHOTOS_PER_ORDER), 'exit', 1)).toMatch(/por OS/);
    expect(photoLimitMessage(ph('repair', 10), 'exit', 1)).toBeNull(); // limite da saída é à parte
  });
});

describe('inventário no celular', () => {
  const parts = [
    part({ id: '1', name: 'Fonte 24V', code: 'FNT-24', location: 'A1', quantity: 5, imageUrl: 'https://x/part-photos/1/a.webp' }),
    part({ id: '2', name: 'Cabo AC', code: 'CAB-1', location: 'B2', quantity: 3 }),
    part({ id: '3', name: 'Ventoinha', code: 'VNT-9', skuManufacturer: 'FAN-900', location: 'A1', quantity: 0 }),
  ];
  it('contagem: só inteiros não negativos', () => {
    expect(parseCount('12')).toBe(12);
    expect(parseCount(' 0 ')).toBe(0);
    expect(['', '-1', '2,5', 'abc', '99999999'].map(parseCount)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
  it('busca por nome, SKU e local, ignorando acentos', () => {
    expect(matchesQuery(parts[2], 'fan-900')).toBe(true);
    expect(matchesQuery(parts[0], 'ventoinha')).toBe(false);
    expect(matchesQuery(part({ name: 'Ventoinha rápida' }), 'rapida')).toBe(true);
  });
  it('filtros: sem foto, não contadas, contadas e com diferença', () => {
    const counts = { '1': 5, '2': 2 };
    const ids = (f: any, loc = '') => takeList(parts, counts, { q: '', filter: f, location: loc }).map((p) => p.id);
    expect(ids('nophoto')).toEqual(['2', '3']);
    expect(ids('pending')).toEqual(['3']);
    expect(ids('counted')).toEqual(['1', '2']);
    expect(ids('diff')).toEqual(['2']);
    expect(ids('all', 'A1')).toEqual(['1', '3']);
  });
  it('diferenças e progresso', () => {
    const counts = { '1': 5, '2': 2, '3': 4 };
    expect(isDiff(parts[0], counts)).toBe(false);
    expect(divergences(parts, counts).map((d) => [d.part.id, d.delta])).toEqual([['2', -1], ['3', 4]]);
    expect(takeProgress(parts, counts)).toEqual({ total: 3, counted: 3, withPhoto: 1, diffs: 2 });
    expect(locationsOf(parts)).toEqual(['A1', 'B2']);
  });
  it('rascunho: guarda, recupera e ignora lixo', () => {
    const mem: Record<string, string> = {};
    const store = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
    saveDraft({ a: 3, b: 0 }, store);
    expect(loadDraft(store)).toEqual({ a: 3, b: 0 });
    mem['mci-stocktake-v1'] = JSON.stringify({ a: 2, b: -1, c: 'x', d: 1.5 });
    expect(loadDraft(store)).toEqual({ a: 2 });
    saveDraft({}, store);
    expect(Object.keys(mem)).toHaveLength(0);
    mem['mci-stocktake-v1'] = '{quebrado';
    expect(loadDraft(store)).toEqual({});
  });
});

describe('espaço do plano grátis', () => {
  it('lê a resposta do banco e soma os arquivos', () => {
    const u = usageFromJson({ db_bytes: 41_000_000, buckets: [{ bucket: 'repair-photos', files: 10, bytes: 1_000_000 }, { bucket: 'part-photos', files: 4, bytes: 200_000 }], photo_rows: 10, photo_thumb_bytes: 60_000 });
    expect(filesTotal(u)).toBe(1_200_000);
    expect(u.buckets[0]).toMatchObject({ bucket: 'repair-photos', files: 10 });
    expect(usageFromJson(null)).toMatchObject({ dbBytes: 0, buckets: [] });
  });
  it('avisa a partir de 70 % e fica crítico a partir de 90 %', () => {
    expect(usageTone(FREE_DB_BYTES * 0.5, FREE_DB_BYTES)).toBe('ok');
    expect(usageTone(FREE_DB_BYTES * 0.7, FREE_DB_BYTES)).toBe('warn');
    expect(usageTone(FREE_DB_BYTES * 0.95, FREE_DB_BYTES)).toBe('danger');
  });
});

describe('envio de foto', () => {
  beforeEach(() => { fake = createFakeSupabase({}); });
  const prepared = { full: new Blob(['x']), thumb: 'data:image/webp;base64,AAA', mime: 'image/webp' as const, ext: 'webp' as const };

  it('entrada: caminho por tipo, cache de 1 ano e tipo gravado na linha', async () => {
    const calls: any[] = [];
    (fake.client as any).storage = { from: () => ({ upload: async (p: string, _b: Blob, o: any) => { calls.push([p, o]); return { error: null }; }, remove: async () => ({ error: null }) }) };
    const { uploadPrepared } = await import('../lib/photos');
    await uploadPrepared('OS-9', prepared, { kind: 'entry' });
    expect(calls[0][0]).toMatch(/^OS-9\/entry\/[0-9a-f-]{36}\.webp$/);
    expect(calls[0][1]).toMatchObject({ contentType: 'image/webp', cacheControl: '31536000', upsert: false });
    expect(fake.calls.find((c) => c.table === 'repair_photos' && c.op === 'insert')!.payload).toMatchObject({ order_id: 'OS-9', kind: 'entry', thumb: prepared.thumb });
  });
});

describe('reservas para o almoxarife (sem dados de cliente)', () => {
  it('as reservas do banco viram OS/vendas mínimas e as contas de estoque funcionam igual', async () => {
    const { reservationDocsFromJson, reservedByPart, reservationsOf } = await import('../lib/stock');
    const { orders, purchaseOrders } = reservationDocsFromJson([
      { kind: 'os', id: 'OS-1', status: 'Em Reparo', items: [{ part_id: 'p1', qty: 3 }, { part_id: 'p2', qty: 1 }] },
      { kind: 'os', id: 'OS-2', status: 'Aguardando Peça', items: [{ part_id: 'p1', qty: 2 }] },
      { kind: 'oc', id: 'OC-1', status: 'Pendente', items: [{ part_id: 'p1', qty: 4 }] },
    ]);
    expect(orders).toHaveLength(2);
    expect(purchaseOrders).toHaveLength(1);
    const r = reservedByPart(orders, purchaseOrders);
    expect(r.get('p1')).toBe(9);
    expect(r.get('p2')).toBe(1);
    expect(reservationsOf('p1', orders, purchaseOrders).map((x) => [x.kind, x.id, x.qty, x.clientId])).toEqual([['os', 'OS-1', 3, ''], ['os', 'OS-2', 2, ''], ['oc', 'OC-1', 4, '']]);
  });

  it('resposta vazia ou estranha não quebra', async () => {
    const { reservationDocsFromJson } = await import('../lib/stock');
    expect(reservationDocsFromJson(null)).toEqual({ orders: [], purchaseOrders: [] });
    expect(reservationDocsFromJson({ x: 1 })).toEqual({ orders: [], purchaseOrders: [] });
  });
});
