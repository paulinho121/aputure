// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeSupabase } from './fakeSupabase';
import type { OrderSignature, ServiceOrder } from '../types';
import { OrderStatus } from '../types';

let fake: ReturnType<typeof createFakeSupabase>;
vi.mock('../lib/supabase', () => ({ get supabase() { return fake.client; } }));
const printSpy = vi.fn();
vi.mock('../lib/label', async (orig) => ({ ...(await orig<typeof import('../lib/label')>()), printLabelDocument: (h: string) => printSpy(h) }));

const sig = await import('../lib/signatures');
const label = await import('../lib/label');
const { safeReturnPath } = await import('../lib/returnPath');
const { SignaturePad } = await import('../components/signature/SignaturePad');
const { SignatureModal } = await import('../components/signature/SignatureModal');
const { SignaturesPanel } = await import('../components/signature/SignaturesPanel');
const { LabelDialog } = await import('../components/workshop/LabelDialog');

const PNG = 'data:image/png;base64,' + 'iVBORw0K'.repeat(80);

beforeEach(() => {
  fake = createFakeSupabase({ order_signatures: [] }); fake.signedInAs();
  // jsdom não tem <dialog>, canvas nem PointerEvent.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  const ctx = { fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), fillStyle: '', strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '' };
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
  HTMLCanvasElement.prototype.toDataURL = (() => PNG) as any;
  (window as any).PointerEvent = MouseEvent;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); printSpy.mockClear(); });

const scribble = (canvas: Element, points = 12, span = 60) => {
  fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1 });
  for (let i = 1; i <= points; i++) fireEvent.pointerMove(canvas, { clientX: 10 + (span / points) * i, clientY: 10 + (i % 2) * 15, pointerId: 1 });
  fireEvent.pointerUp(canvas, { pointerId: 1 });
};

describe('lib/signatures', () => {
  it('envia a assinatura com a declaração do tipo e o nome aparado', async () => {
    await sig.signOrder('OS-1', 'entry', '  Maria Silva ', PNG);
    expect(fake.rpcCalls.at(-1)).toEqual({ name: 'sign_order', args: { p_order_id: 'OS-1', p_kind: 'entry', p_signer_name: 'Maria Silva', p_image: PNG, p_statement: sig.SIGNATURE_STATEMENT.entry } });
    expect(sig.SIGNATURE_STATEMENT.delivery).not.toBe(sig.SIGNATURE_STATEMENT.entry);
  });
  it('nome curto e motivo curto nem chegam ao banco', async () => {
    await expect(sig.signOrder('OS-1', 'entry', 'M', PNG)).rejects.toThrow(/nome/);
    await expect(sig.removeSignature('OS-1', 'entry', 'x')).rejects.toThrow(/motivo/);
    expect(fake.rpcCalls).toHaveLength(0);
  });
  it('repassa o erro do banco (ex.: OS entregue)', async () => {
    fake.failOn({ rpc: 'sign_order', message: 'OS OS-1 já foi entregue: somente leitura.' });
    await expect(sig.signOrder('OS-1', 'delivery', 'Maria', PNG)).rejects.toThrow(/já foi entregue/);
  });
  it('lê as assinaturas da OS', async () => {
    fake = createFakeSupabase({ order_signatures: [{ id: 's1', order_id: 'OS-1', kind: 'entry', signer_name: 'Maria', statement: 'x', image: PNG, image_hash: 'abc', signed_by_name: 'Ana', created_at: '2026-01-01T10:00:00Z' }, { id: 's2', order_id: 'OS-2', kind: 'entry', signer_name: 'Outro', statement: 'x', image: PNG, image_hash: 'd', created_at: '2026-01-01T10:00:00Z' }] }); fake.signedInAs();
    const r = await sig.fetchSignatures('OS-1');
    expect(r).toEqual([{ id: 's1', orderId: 'OS-1', kind: 'entry', signerName: 'Maria', statement: 'x', image: PNG, imageHash: 'abc', signedByName: 'Ana', createdAt: '2026-01-01T10:00:00Z' }]);
  });
  it('valida a imagem como o banco', () => {
    expect(sig.isValidSignatureImage(PNG)).toBe(true);
    expect(sig.isValidSignatureImage('data:image/jpeg;base64,' + 'A'.repeat(500))).toBe(false);
    expect(sig.isValidSignatureImage('data:image/png;base64,AAA')).toBe(false);
    expect(sig.isValidSignatureImage('data:image/png;base64,' + 'A'.repeat(90000))).toBe(false);
    expect(sig.isValidSignatureImage('data:image/png;base64,<script>' + 'A'.repeat(500))).toBe(false);
  });
});

describe('quadro de assinatura', () => {
  it('só vale com traço de verdade; um toque não conta; Limpar zera', () => {
    const onChange = vi.fn();
    render(<SignaturePad onChange={onChange} />);
    const canvas = screen.getByRole('img', { name: /Quadro de assinatura/ });
    fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 6, clientY: 6, pointerId: 1 });
    fireEvent.pointerUp(canvas);
    expect(onChange).not.toHaveBeenCalledWith(true);
    scribble(canvas);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(/Assinatura registrada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Limpar/ }));
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByText(/Assine no quadro/)).toBeTruthy();
  });
});

describe('janela de assinatura', () => {
  it('confirmar fica travado até assinar e nomear; depois grava e fecha', async () => {
    const onSigned = vi.fn(); const onClose = vi.fn();
    render(<SignatureModal open onClose={onClose} orderId="OS-1" kind="delivery" defaultName="Ana Souza" onSigned={onSigned} />);
    const confirm = screen.getByRole('button', { name: /Confirmar assinatura/ }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText(/recebi da MCI/)).toBeTruthy();
    scribble(screen.getByRole('img', { name: /Quadro de assinatura/ }));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(onSigned).toHaveBeenCalled());
    expect(fake.rpcCalls.at(-1)).toMatchObject({ name: 'sign_order', args: { p_order_id: 'OS-1', p_kind: 'delivery', p_signer_name: 'Ana Souza', p_image: PNG } });
    expect(onClose).toHaveBeenCalled();
  });
  it('erro do banco mantém a janela aberta', async () => {
    fake.failOn({ rpc: 'sign_order', message: 'Esta OS já tem a assinatura de entrada.' });
    const onClose = vi.fn(); const onSigned = vi.fn();
    render(<SignatureModal open onClose={onClose} orderId="OS-1" kind="entry" defaultName="Ana" onSigned={onSigned} />);
    scribble(screen.getByRole('img', { name: /Quadro de assinatura/ }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmar assinatura/ }));
    await waitFor(() => expect(fake.rpcCalls.some((c) => c.name === 'sign_order')).toBe(true));
    expect(onSigned).not.toHaveBeenCalled(); expect(onClose).not.toHaveBeenCalled();
  });
});

describe('painel de assinaturas da OS', () => {
  const signed: OrderSignature = { id: 's1', orderId: 'OS-1', kind: 'entry', signerName: 'Maria Silva', statement: 'x', image: PNG, imageHash: 'abcdef0123456789ffff', signedByName: 'Ana', createdAt: '2026-01-01T10:00:00Z' };
  const base = { orderId: 'OS-1', clientName: 'Maria Silva', onChanged: vi.fn(), locked: false, canCollect: true, canRemove: false };

  it('mostra assinada x pendente e quem coletou', () => {
    render(<SignaturesPanel {...base} signatures={[signed]} />);
    expect(screen.getByAltText('Assinatura de Maria Silva')).toBeTruthy();
    expect(screen.getByText(/coletada por Ana/)).toBeTruthy();
    expect(screen.getByText('Assinada')).toBeTruthy(); expect(screen.getByText('Pendente')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Coletar assinatura/ })).toHaveLength(1); // só a entrega falta
    expect(screen.queryByRole('button', { name: /Remover/ })).toBeNull();
  });
  it('OS entregue: nada de coletar nem remover', () => {
    render(<SignaturesPanel {...base} signatures={[signed]} locked canRemove />);
    expect(screen.queryByRole('button', { name: /Coletar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remover/ })).toBeNull();
    expect(screen.getByText(/OS entregue/)).toBeTruthy();
  });
  it('quem não pode coletar não vê o botão', () => {
    render(<SignaturesPanel {...base} signatures={[]} canCollect={false} />);
    expect(screen.queryByRole('button', { name: /Coletar/ })).toBeNull();
  });
  it('administrador remove com motivo', async () => {
    const onChanged = vi.fn();
    render(<SignaturesPanel {...base} onChanged={onChanged} signatures={[signed]} canRemove />);
    fireEvent.click(screen.getByRole('button', { name: /Remover$/ }));
    const go = screen.getByRole('button', { name: 'Remover assinatura' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'assinou na OS errada' } });
    fireEvent.click(go);
    await waitFor(() => expect(fake.rpcCalls.at(-1)).toEqual({ name: 'remove_order_signature', args: { p_order_id: 'OS-1', p_kind: 'entry', p_reason: 'assinou na OS errada' } }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});

describe('etiqueta', () => {
  const order = { id: 'OS-2026-0042', clientId: 'c', model: 'Amaran 200x S', serialNumber: 'SN123', condition: '', faultDescription: '', accessories: [], entryDate: '2026-03-04T12:00:00Z', status: OrderStatus.PENDING, serviceType: 'Paid', items: [], laborCost: 0, photos: [], trackingToken: 'SEGREDO-TOKEN' } as unknown as ServiceOrder;

  it('QR aponta para a bancada (nunca para o rastreio do cliente) e o documento tem o tamanho exato', () => {
    expect(label.labelQrUrl('https://app.x', 'OS-2026-0042')).toBe('https://app.x/#/bench?os=OS-2026-0042');
    const doc = label.buildLabelDocument('<div>ETQ</div>', label.labelSize('medium'), 3);
    expect(doc).toContain('@page{size:62mm 40mm;margin:0}');
    expect(doc.match(/<div>ETQ<\/div>/g)).toHaveLength(3);
    expect(doc.match(/page-break-after:always/g)).toHaveLength(2);
    expect(label.labelSize('nada').key).toBe('medium');
    expect([0, -3, 99, NaN, 2.7].map(label.clampCopies)).toEqual([1, 1, label.MAX_LABEL_COPIES, 1, 2]);
  });

  it('prévia mostra OS, modelo e cliente; imprimir manda a etiqueta, sem o token de rastreio', () => {
    render(<LabelDialog open onClose={() => {}} order={order} client={{ name: 'Estúdio Luz' }} />);
    expect(screen.getAllByText('OS-2026-0042').length).toBeGreaterThan(0);
    expect(screen.getByText('Amaran 200x S')).toBeTruthy();
    expect(screen.getByText('Estúdio Luz')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Cópias'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /Imprimir etiqueta/ }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    const html = printSpy.mock.calls[0][0] as string;
    expect(html).toContain('<svg');
    expect(html.match(/OS-2026-0042/g)!.length).toBe(2);
    expect(html).not.toContain('SEGREDO-TOKEN');
  });

  it('lembra o tamanho escolhido', () => {
    render(<LabelDialog open onClose={() => {}} order={order} />);
    fireEvent.change(screen.getByLabelText('Tamanho da etiqueta'), { target: { value: 'large' } });
    expect(label.loadLabelSize().key).toBe('large');
    localStorage.clear();
  });
});

describe('voltar depois do login', () => {
  it('só aceita caminho interno', () => {
    expect(safeReturnPath('/bench?os=OS-1')).toBe('/bench?os=OS-1');
    expect(safeReturnPath('//evil.com')).toBe('/');
    expect(safeReturnPath('https://evil.com')).toBe('/');
    expect(safeReturnPath('/login')).toBe('/');
    expect(safeReturnPath(undefined)).toBe('/');
  });
});
