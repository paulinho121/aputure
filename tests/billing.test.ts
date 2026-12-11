// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { BillingInputError, buildBillingPlan, handleBilling, interpretUpstream, type BillingDeps } from '../api/faturamento';
import { BILLING_EMITTER_CNPJ, buildQuoteForBilling, canBill, canSendQuote, inspectNfeXml } from '../lib/billing';
import { OrderStatus, type Client, type Part, type ServiceOrder } from '../types';
import { can } from '../lib/permissions';
import { MAX_PDF_BYTES, consultTarget, interpretConsult, pdfAttachment } from '../api/faturamento';
import { buildQuotePdf, pdfSafe, quotePdfFileName, technicianFor } from '../lib/quotePdf';

const KEY = '35261205502390000383550010000001231000001234';
const nfe = (over: { cnpj?: string; cStat?: string; prot?: boolean; key?: string } = {}) => `<?xml version="1.0"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${over.key ?? KEY}" versao="4.00">
<ide><nNF>123</nNF><serie>1</serie><dhEmi>2026-12-08T10:00:00-03:00</dhEmi></ide>
<emit><CNPJ>${over.cnpj ?? BILLING_EMITTER_CNPJ}</CNPJ><xNome>MCI COMERCIO LTDA</xNome></emit>
<det nItem="1"><prod><cProd>P1</cProd><xProd>Fonte</xProd><qCom>1.0000</qCom><vUnCom>890.00</vUnCom></prod></det>
<det nItem="2"><prod><cProd>P2</cProd><xProd>Cabo</xProd><qCom>2.0000</qCom><vUnCom>24.00</vUnCom></prod></det>
<total><ICMSTot><vNF>938.00</vNF></ICMSTot></total></infNFe></NFe>
${over.prot === false ? '' : `<protNFe versao="4.00"><infProt><cStat>${over.cStat ?? '100'}</cStat></infProt></protNFe>`}</nfeProc>`;
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

describe('conferência do XML antes de enviar (navegador)', () => {
  it('nota autorizada da filial SP: sem problemas, com dados', () => {
    const r = inspectNfeXml(nfe());
    expect(r.problems).toEqual([]);
    expect(r).toMatchObject({ key: KEY, number: '123', issuedOn: '2026-12-08', total: 938, itemCount: 2, emitterCnpj: BILLING_EMITTER_CNPJ });
  });

  it('recusa nota sem protocolo, não autorizada, de outro emissor ou que não é NF-e', () => {
    expect(inspectNfeXml(nfe({ prot: false })).problems.join(' ')).toMatch(/protocolo/);
    expect(inspectNfeXml(nfe({ cStat: '101' })).problems.join(' ')).toMatch(/não está autorizada/);
    expect(inspectNfeXml(nfe({ cnpj: '11111111000191' })).problems.join(' ')).toMatch(/filial SP/);
    expect(inspectNfeXml('<a><b></a>').problems[0]).toMatch(/XML válido/);
    expect(inspectNfeXml('<outra/>').problems[0]).toMatch(/não é uma NF-e/);
  });
});

describe('pedido ao faturamento (servidor)', () => {
  it('NF-e: monta o corpo com id_externo fixo pela OS + chave e manda o XML como veio', () => {
    const plan = buildBillingPlan({ orderId: 'OS-2026-0009', tipo: 'nfe_pecas', xmlBase64: b64(nfe()), observacao: 'Peças da OS' });
    expect(plan).toMatchObject({ tipo: 'nfe_pecas', externalId: `OS-2026-0009-NFE-${KEY}`, numero: '123', amount: 938 });
    expect(plan.upstream).toMatchObject({ tipo: 'nfe_pecas', id_externo: `OS-2026-0009-NFE-${KEY}`, observacao: 'Peças da OS' });
    expect(plan.upstream.xml_base64).toBe(b64(nfe()));
  });

  it('NF-e: recusa sem protocolo/cStat 100, sem chave, base64 ruim e arquivo enorme', () => {
    expect(() => buildBillingPlan({ orderId: 'OS-1', tipo: 'nfe_pecas', xmlBase64: b64(nfe({ prot: false })) })).toThrow(/autorizada/);
    expect(() => buildBillingPlan({ orderId: 'OS-1', tipo: 'nfe_pecas', xmlBase64: b64(nfe({ cStat: '110' })) })).toThrow(/autorizada/);
    expect(() => buildBillingPlan({ orderId: 'OS-1', tipo: 'nfe_pecas', xmlBase64: b64('<x/>') })).toThrow(/não é uma NF-e/);
    expect(() => buildBillingPlan({ orderId: 'OS-1', tipo: 'nfe_pecas', xmlBase64: '%%%' })).toThrow(/base64/);
    expect(() => buildBillingPlan({ orderId: 'OS-1', tipo: 'nfe_pecas', xmlBase64: 'A'.repeat(4_400_000) })).toThrow(/grande demais/);
  });

  it('NFS-e: aceita dados válidos e normaliza o valor', () => {
    const plan = buildBillingPlan({ orderId: 'OS-2026-0009', tipo: 'nfse_servico', numero: '345', dataEmissao: '2026-12-08', cliente: 'CINEMA EXEMPLO LTDA', valor: '1250,5', observacao: 'Manutenção' });
    expect(plan.externalId).toBe('OS-2026-0009-NFSE-345');
    expect(plan.upstream).toEqual({ tipo: 'nfse_servico', id_externo: 'OS-2026-0009-NFSE-345', numero: '345', data_emissao: '2026-12-08', cliente: 'CINEMA EXEMPLO LTDA', valor: 1250.5, observacao: 'Manutenção' });
  });

  it('NFS-e: recusa número vazio/longo, data ruim, cliente vazio, valor negativo e tipo desconhecido', () => {
    const ok = { orderId: 'OS-1', tipo: 'nfse_servico', numero: '1', dataEmissao: '2026-12-08', cliente: 'X Y', valor: 10 } as const;
    expect(() => buildBillingPlan({ ...ok, numero: '' })).toThrow(BillingInputError);
    expect(() => buildBillingPlan({ ...ok, numero: '1'.repeat(13) })).toThrow(/máximo/);
    expect(() => buildBillingPlan({ ...ok, dataEmissao: '08/12/2026' })).toThrow(/data/i);
    expect(() => buildBillingPlan({ ...ok, dataEmissao: '2026-13-45' })).toThrow(/data/i);
    expect(() => buildBillingPlan({ ...ok, cliente: ' ' })).toThrow(/obrigatório/);
    expect(() => buildBillingPlan({ ...ok, valor: -1 })).toThrow(/Valor/);
    expect(() => buildBillingPlan({ ...ok, tipo: 'outro' as any })).toThrow(/Tipo/);
    expect(() => buildBillingPlan({ ...ok, orderId: 'OS 1; drop' })).toThrow(/OS inválida/);
  });

  it('traduz as respostas do faturamento (201, 409 = sucesso; 400/404 = erro dele; 401/5xx = nosso)', () => {
    const plan = buildBillingPlan({ orderId: 'OS-1', tipo: 'nfse_servico', numero: '9', dataEmissao: '2026-12-08', cliente: 'AB', valor: 1 });
    expect(interpretUpstream(201, { numero: '9' }, plan)).toMatchObject({ http: 200, body: { ok: true, duplicado: false } });
    expect(interpretUpstream(409, { duplicado: true }, plan)).toMatchObject({ http: 200, body: { ok: true, duplicado: true } });
    expect(interpretUpstream(400, { error: 'Data inválida' }, plan)).toEqual({ http: 422, body: { ok: false, error: 'Data inválida' } });
    expect(interpretUpstream(404, { error: 'CNPJ não é da filial SP' }, plan).body.error).toMatch(/filial SP/);
    expect(interpretUpstream(401, {}, plan).body.error).toMatch(/segredo/);
    expect(interpretUpstream(500, {}, plan)).toMatchObject({ http: 502, body: { ok: false } });
    expect(JSON.stringify(interpretUpstream(401, {}, plan))).not.toMatch(/x-webhook/i);
  });
});

// --- handler com dependências falsas
const call = async (deps: Partial<BillingDeps>, opts: { method?: string; auth?: string; body?: unknown; url?: string } = {}) => {
  const forwarded: any[] = [];
  const full: BillingDeps = {
    config: { url: 'https://fat.example/api/assistencia-nota', secret: 'S3CRET' },
    authorize: async () => ({ role: 'tecnico' }),
    orderStatus: async () => ({ status: 'Pronto', approved: true }),
    forward: async (m, u, s, b) => { forwarded.push({ m, u, s, b }); return { status: 201, json: { ok: true, numero: '9' } }; },
    ...deps,
  };
  const req: any = { method: opts.method ?? 'POST', url: opts.url ?? '/api/faturamento', headers: { authorization: opts.auth ?? 'Bearer tok' }, body: opts.body };
  let status = 0; let text = '';
  const res: any = { statusCode: 0, setHeader() {}, end(t: string) { status = res.statusCode; text = t; } };
  await handleBilling(req, res, full);
  return { status, json: JSON.parse(text), forwarded };
};
const nfseBody = { orderId: 'OS-2026-0009', tipo: 'nfse_servico', numero: '345', dataEmissao: '2026-12-08', cliente: 'CINEMA', valor: 100 };

describe('função /api/faturamento', () => {
  it('envia com o segredo no header e devolve o necessário para registrar', async () => {
    const r = await call({}, { body: nfseBody });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, duplicado: false, externalId: 'OS-2026-0009-NFSE-345', amount: 100 });
    expect(r.forwarded[0]).toMatchObject({ m: 'POST', s: 'S3CRET', u: 'https://fat.example/api/assistencia-nota' });
    expect(JSON.stringify(r.json)).not.toContain('S3CRET');
  });

  it('exige login, equipe e configuração', async () => {
    expect((await call({}, { body: nfseBody, auth: '' })).status).toBe(401);
    expect((await call({ authorize: async () => null }, { body: nfseBody })).status).toBe(401);
    expect((await call({ authorize: async () => ({ role: 'cliente' }) }, { body: nfseBody })).status).toBe(403);
    expect((await call({ authorize: async () => ({ role: 'almoxarife' }) }, { body: nfseBody })).status).toBe(403);
    expect((await call({ config: {} }, { body: nfseBody })).status).toBe(503);
    expect((await call({}, { method: 'DELETE' })).status).toBe(405);
  });

  it('não envia se a OS não existe ou ainda não está pronta', async () => {
    const a = await call({ orderStatus: async () => null }, { body: nfseBody });
    expect(a.status).toBe(404); expect(a.forwarded).toHaveLength(0);
    const b = await call({ orderStatus: async () => ({ status: 'Em Reparo', approved: true }) }, { body: nfseBody });
    expect(b.status).toBe(409); expect(b.forwarded).toHaveLength(0);
    expect((await call({ orderStatus: async () => ({ status: 'Entregue', approved: true }) }, { body: nfseBody })).status).toBe(200);
  });

  it('pedido inválido não chega ao faturamento; duplicado (409) vira sucesso; queda vira 502', async () => {
    const bad = await call({}, { body: { ...nfseBody, valor: -5 } });
    expect(bad.status).toBe(400); expect(bad.forwarded).toHaveLength(0);
    const dup = await call({ forward: async () => ({ status: 409, json: { duplicado: true } }) }, { body: nfseBody });
    expect(dup.json).toMatchObject({ ok: true, duplicado: true });
    const down = await call({ forward: async () => { throw new Error('timeout'); } }, { body: nfseBody });
    expect(down.status).toBe(502);
    const refused = await call({ forward: async () => ({ status: 404, json: { error: 'CNPJ do emissor não é da filial SP' } }) }, { body: nfseBody });
    expect(refused.status).toBe(422);
    expect(refused.json.error).toMatch(/filial SP/);
  });

  it('teste de conexão: só administrador, e não cria nada', async () => {
    expect((await call({}, { method: 'GET' })).status).toBe(403);
    const ok = await call({ authorize: async () => ({ role: 'admin' }), forward: async () => ({ status: 200, json: { ok: true } }) }, { method: 'GET' });
    expect(ok.json).toEqual({ ok: true });
    const bad = await call({ authorize: async () => ({ role: 'admin' }), forward: async () => ({ status: 401, json: {} }) }, { method: 'GET' });
    expect(bad.json.ok).toBe(false);
    expect(bad.json.error).toMatch(/segredo/);
  });
});

describe('regras no app', () => {
  it('só OS pronta ou entregue vai ao faturamento; equipe de balcão/bancada envia, almoxarife e cliente não', () => {
    expect(canBill('Pronto')).toBe(true);
    expect(canBill('Entregue')).toBe(true);
    expect(canBill('Em Reparo')).toBe(false);
    expect(canBill('Aguardando Manutenção')).toBe(false);
    expect(can({ role: 'tecnico' }, 'billing.send')).toBe(true);
    expect(can({ role: 'almoxarife' }, 'billing.send')).toBe(false);
    expect(can({ role: 'cliente' }, 'billing.send')).toBe(false);
  });
});

// ---------- Orçamento aprovado (tipo "orcamento") ----------
const FAKE_PDF = btoa('%PDF-1.4\n% teste'); // começa com %PDF
const quote = (over: Record<string, unknown> = {}) => ({
  data_aprovacao: '2026-12-10',
  cliente: { nome: 'Paulinho Fernando', documento: '12345678901', telefone: '11999990000', email: 'a@b.co' },
  equipamento: { modelo: 'LS 600X', numero_serie: 'dsklda45646' },
  pecas: [{ codigo: 'AP-F1', descricao: 'Fonte 600W', ncm: '85044090', quantidade: 1, valor_unitario: 890 }, { descricao: 'Cabo', quantidade: 2, valor_unitario: 24.5 }],
  desconto_pecas_percentual: 10,
  mao_de_obra: { descricao: 'Troca da fonte', valor: 20 },
  frete: { metodo: 'Retirada no local', valor: 0 },
  total: 865.1, // (890 + 2 x 24,50) x 0,9 + 20 = 845,10 + 20
  arquivo_nome: 'orcamento-OS-2026-0260.pdf',
  arquivo_base64: FAKE_PDF,
  ...over,
});
const orc = (over: Record<string, unknown> = {}) => ({ orderId: 'OS-2026-0260', tipo: 'orcamento', orcamento: quote(over) });

describe('orçamento: pedido ao faturamento', () => {
  it('monta o corpo no formato combinado e com id_externo fixo por OS', () => {
    const plan = buildBillingPlan(orc());
    expect(plan).toMatchObject({ tipo: 'orcamento', externalId: 'OS-2026-0260-ORC', amount: 865.1 });
    expect(plan.upstream).toMatchObject({
      tipo: 'orcamento', id_externo: 'OS-2026-0260-ORC', numero_os: 'OS-2026-0260', data_aprovacao: '2026-12-10', tipo_servico: 'pago',
      cliente: { nome: 'Paulinho Fernando', documento: '12345678901' }, equipamento: { modelo: 'LS 600X' },
      desconto_pecas_percentual: 10, mao_de_obra: { valor: 20 }, total: 865.1,
    });
    expect((plan.upstream as any).pecas).toHaveLength(2);
    expect(plan.upstream).toMatchObject({ arquivo_nome: 'orcamento-OS-2026-0260.pdf', arquivo_base64: FAKE_PDF });
  });

  it('aceita só mão de obra, ou só peças; recusa orçamento vazio', () => {
    expect(buildBillingPlan(orc({ pecas: [], desconto_pecas_percentual: 0, frete: undefined, total: 20 })).amount).toBe(20);
    expect(buildBillingPlan(orc({ mao_de_obra: undefined, frete: undefined, desconto_pecas_percentual: 0, total: 939 })).amount).toBe(939);
    expect(() => buildBillingPlan(orc({ pecas: [], mao_de_obra: undefined, frete: undefined, total: 0 }))).toThrow(/peças ou mão de obra/);
  });

  it('confere o total contra a soma dos itens, e a mensagem mostra a soma calculada', () => {
    expect(() => buildBillingPlan(orc({ total: 900 }))).toThrow(/não bate com a soma dos itens \(R\$ 865\.10\)/);
    expect(() => buildBillingPlan(orc({ total: 865.11 }))).not.toThrow(); // folga de 1 centavo
  });

  it('exige cliente, descrição, quantidade maior que zero e data válida; recusa valores negativos', () => {
    expect(() => buildBillingPlan(orc({ cliente: { nome: ' ' } }))).toThrow(/Cliente/);
    expect(() => buildBillingPlan(orc({ pecas: [{ descricao: '', quantidade: 1, valor_unitario: 1 }], total: 1 }))).toThrow(/descrição/);
    expect(() => buildBillingPlan(orc({ pecas: [{ descricao: 'X', quantidade: 0, valor_unitario: 1 }], total: 1 }))).toThrow(/quantidade/);
    expect(() => buildBillingPlan(orc({ pecas: [{ descricao: 'X', quantidade: 1, valor_unitario: -1 }], total: 1 }))).toThrow(/valor/i);
    expect(() => buildBillingPlan(orc({ data_aprovacao: '10/12/2026' }))).toThrow(/Data de aprovação/);
    expect(() => buildBillingPlan(orc({ desconto_pecas_percentual: 120 }))).toThrow(/Desconto/);
    expect(() => buildBillingPlan({ orderId: 'OS-1', tipo: 'orcamento' })).toThrow(BillingInputError);
  });

  it('respostas: 201 novo, 200 atualizado, 409 já faturado vira erro (diferente das notas)', () => {
    const plan = buildBillingPlan(orc());
    expect(interpretUpstream(201, {}, plan)).toMatchObject({ http: 200, body: { ok: true, atualizado: false } });
    expect(interpretUpstream(200, { atualizado: true }, plan)).toMatchObject({ http: 200, body: { ok: true, atualizado: true } });
    const faturado = interpretUpstream(409, { duplicado: true }, plan);
    expect(faturado.http).toBe(409);
    expect(faturado.body).toMatchObject({ ok: false });
    expect(String(faturado.body.error)).toMatch(/faturado ou cancelado/);
    expect(interpretUpstream(400, { error: 'O total não bate (soma R$ 10,00)' }, plan).body.error).toMatch(/soma/);
  });
});

describe('orçamento: função /api/faturamento', () => {
  it('só envia depois que o cliente aprovou', async () => {
    for (const status of ['Recebido', 'Em Análise', 'Aguardando Aprovação', 'Devolução']) {
      const r = await call({ orderStatus: async () => ({ status, approved: false }) }, { body: orc() });
      expect(r.status).toBe(409); expect(r.forwarded).toHaveLength(0);
    }
    for (const status of ['Aguardando Manutenção', 'Em Reparo', 'Pronto', 'Entregue']) {
      expect((await call({ orderStatus: async () => ({ status, approved: true }) }, { body: orc() })).status).toBe(200);
    }
    // Aguardando Peça só conta se já houve aprovação
    expect((await call({ orderStatus: async () => ({ status: 'Aguardando Peça', approved: false }) }, { body: orc() })).status).toBe(409);
    expect((await call({ orderStatus: async () => ({ status: 'Aguardando Peça', approved: true }) }, { body: orc() })).status).toBe(200);
  });

  it('envia o corpo ao faturamento com o segredo e devolve o necessário para registrar', async () => {
    const r = await call({ forward: async (m, u, s, b) => { r0.push({ m, s, b }); return { status: 201, json: {} }; } }, { body: orc() });
    expect(r.json).toMatchObject({ ok: true, atualizado: false, tipo: 'orcamento', externalId: 'OS-2026-0260-ORC', amount: 865.1 });
    expect(r0[0]).toMatchObject({ m: 'POST', s: 'S3CRET', b: { tipo: 'orcamento', numero_os: 'OS-2026-0260' } });
  });

  it('reenvio é atualização; orçamento já faturado volta como erro e não registra nada', async () => {
    const up = await call({ forward: async () => ({ status: 200, json: { atualizado: true } }) }, { body: orc() });
    expect(up.json).toMatchObject({ ok: true, atualizado: true });
    const done = await call({ forward: async () => ({ status: 409, json: { duplicado: true } }) }, { body: orc() });
    expect(done.status).toBe(409);
    expect(done.json.ok).toBe(false);
  });
});
const r0: any[] = [];

describe('orçamento: montagem a partir da OS (navegador)', () => {
  const order = {
    id: 'OS-2026-0260', clientId: 'c1', model: 'LS 600X', serialNumber: 'dsklda45646', condition: '', faultDescription: '', accessories: [],
    entryDate: '2026-12-10', status: OrderStatus.WAITING_MAINTENANCE, serviceType: 'Paid', approvedAt: '2026-12-10T15:00:00Z',
    items: [{ partId: 'p1', quantity: 1, unitPrice: 890 }, { partId: 'gone', quantity: 2, unitPrice: 24.5 }],
    laborCost: 20, laborDescription: 'Troca da fonte', shippingCost: 0, shippingMethod: 'Retirada no local', discount: 10, photos: [],
    technicalReport: 'Fonte queimada.',
  } as unknown as ServiceOrder;
  const client = { id: 'c1', name: 'Paulinho Fernando', document: '123.456.789-01', phone: '(11) 99999-0000', email: 'a@b.co' } as Client;
  const parts = [{ id: 'p1', name: 'Fonte 600W', code: 'AP-F1', ncm: '8504.40.90' }] as Part[];

  it('usa as mesmas contas da tela de Orçamentos e o formato do faturamento', () => {
    const q = buildQuoteForBilling(order, client, parts, '2026-12-11');
    expect(q).toMatchObject({
      data_aprovacao: '2026-12-10', desconto_pecas_percentual: 10, total: 865.1,
      cliente: { nome: 'Paulinho Fernando', documento: '12345678901', telefone: '11999990000' },
      equipamento: { modelo: 'LS 600X', numero_serie: 'dsklda45646' },
      mao_de_obra: { descricao: 'Troca da fonte', valor: 20 }, frete: { metodo: 'Retirada no local', valor: 0 }, observacao: 'Fonte queimada.',
    });
    expect(q.pecas[0]).toEqual({ codigo: 'AP-F1', descricao: 'Fonte 600W', ncm: '85044090', quantidade: 1, valor_unitario: 890 });
    expect(q.pecas[1].descricao).toBe('Item diverso'); // peça que não está mais no estoque não quebra o envio
    // e o servidor aceita exatamente o que o navegador monta
    expect(() => buildBillingPlan({ orderId: order.id, tipo: 'orcamento', orcamento: { ...q, arquivo_nome: 'o.pdf', arquivo_base64: FAKE_PDF } })).not.toThrow();
  });

  it('sem data de aprovação usa a data de hoje; só garantia não é faturada', () => {
    expect(buildQuoteForBilling({ ...order, approvedAt: undefined }, client, parts, '2026-12-11').data_aprovacao).toBe('2026-12-11');
    expect(canSendQuote({ status: 'Aguardando Manutenção', approvedAt: undefined, serviceType: 'Paid' } as any)).toBe(true);
    expect(canSendQuote({ status: 'Aguardando Aprovação', approvedAt: undefined, serviceType: 'Paid' } as any)).toBe(false);
    expect(canSendQuote({ status: 'Aguardando Peça', approvedAt: undefined, serviceType: 'Paid' } as any)).toBe(false);
    expect(canSendQuote({ status: 'Aguardando Peça', approvedAt: '2026-12-10', serviceType: 'Paid' } as any)).toBe(true);
    expect(canSendQuote({ status: 'Em Reparo', approvedAt: '2026-12-10', serviceType: 'Warranty' } as any)).toBe(false);
  });
});

describe('função /api/faturamento: configuração e falhas de rede (502)', () => {
  it('limpa espaços e quebras de linha do segredo e da URL colados na Vercel', async () => {
    const r = await call({ config: { url: ' https://fat.example/api/assistencia-nota\n', secret: 'S3CRET\n' } }, { body: nfseBody });
    expect(r.status).toBe(200);
    expect(r.forwarded[0]).toMatchObject({ u: 'https://fat.example/api/assistencia-nota', s: 'S3CRET' });
  });

  it('segredo ou URL inválidos viram aviso claro (503), sem tentar o envio', async () => {
    const a = await call({ config: { url: 'https://fat.example/x', secret: 'abc def' } }, { body: nfseBody });
    expect(a.status).toBe(503); expect(a.json.error).toMatch(/FATURAMENTO_AT_SECRET/); expect(a.forwarded).toHaveLength(0);
    const b = await call({ config: { url: 'faturamento.example/x', secret: 'abc' } }, { body: nfseBody });
    expect(b.status).toBe(503); expect(b.json.error).toMatch(/FATURAMENTO_AT_URL/);
    const c = await call({ config: { url: 'http://fat.example/x', secret: 'abc' } }, { body: nfseBody });
    expect(c.status).toBe(503);
  });

  it('falha de rede mostra o motivo (sem expor nada sensível) e resposta estranha mostra o status', async () => {
    const down = await call({ forward: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } }, { body: nfseBody });
    expect(down.status).toBe(502);
    expect(down.json.error).toMatch(/ENOTFOUND/);
    expect(JSON.stringify(down.json)).not.toContain('S3CRET');
    const odd = await call({ forward: async () => ({ status: 503, json: {} }) }, { body: nfseBody });
    expect(odd.status).toBe(502);
    expect(odd.json.error).toMatch(/respondeu 503/);
    const withMsg = await call({ forward: async () => ({ status: 500, json: { error: 'Falha ao gravar orçamento' } }) }, { body: nfseBody });
    expect(withMsg.status).toBe(502);
    expect(withMsg.json.error).toMatch(/respondeu 500.*Falha ao gravar orçamento/);
    const withId = await call({ forward: async () => ({ status: 500, json: { detalhe: 'x' }, vercelId: 'gru1::abc-123' }) }, { body: nfseBody });
    expect(withId.json.error).toMatch(/respondeu 500.*detalhe.*X-Vercel-Id: gru1::abc-123/);
  });
});

describe('orçamento: PDF obrigatório no envio', () => {
  it('sem PDF, ou com PDF inválido, o orçamento não é enviado', () => {
    expect(() => buildBillingPlan(orc({ arquivo_base64: undefined }))).toThrow(/PDF do orçamento é obrigatório/);
    expect(() => buildBillingPlan(orc({ arquivo_base64: '  ' }))).toThrow(/obrigatório/);
    expect(() => buildBillingPlan(orc({ arquivo_base64: 'não é base64!!' }))).toThrow(/corrompido/);
    expect(() => buildBillingPlan(orc({ arquivo_base64: btoa('<html>oi</html>') }))).toThrow(/não é um PDF/);
  });

  it('aceita o prefixo data:application/pdf, normaliza o nome e usa um nome padrão se vier vazio', () => {
    const a = pdfAttachment({ arquivo_nome: '../../etc/orcamento OS-1.PDF', arquivo_base64: `data:application/pdf;base64,${FAKE_PDF}` }, 'OS-2026-0261');
    expect(a.arquivo_base64).toBe(FAKE_PDF);
    expect(a.arquivo_nome).toBe('.._.._etc_orcamento OS-1.pdf');
    expect(a.arquivo_nome).not.toContain('/');
    expect(pdfAttachment({ arquivo_base64: FAKE_PDF }, 'OS-2026-0261').arquivo_nome).toBe('orcamento-OS-2026-0261.pdf');
  });

  it('recusa PDF acima do limite', () => {
    const big = 'JVBER' + 'A'.repeat(Math.ceil((MAX_PDF_BYTES * 4) / 3));
    expect(() => pdfAttachment({ arquivo_base64: big.slice(0, big.length - (big.length % 4)) }, 'OS-1')).toThrow(/passa de 3 MB/);
  });

  it('o pedido chega ao faturamento com os dois campos do arquivo', async () => {
    const r = await call({}, { body: orc() });
    expect(r.status).toBe(200);
    expect(r.forwarded[0].b).toMatchObject({ arquivo_nome: 'orcamento-OS-2026-0260.pdf', arquivo_base64: FAKE_PDF });
  });
});

describe('PDF do orçamento (conteúdo da impressão, gerado como texto)', () => {
  const order = {
    id: 'OS-2026-0261', clientId: 'c1', model: 'MC Pro', serialNumber: '7ACDAC10208F', serviceType: 'Paid', status: 'Aguardando Manutenção',
    faultDescription: 'Display sem imagem', accessories: ['Cabo AC', 'Case'], entryDate: '2026-12-01T10:00:00Z',
    items: [{ partId: 'p1', quantity: 2, unitPrice: 99 }], laborCost: 150, laborDescription: 'Troca do display e testes', shippingCost: 20, shippingMethod: 'Retirada', discount: 10,
  } as unknown as ServiceOrder;
  const client = { id: 'c1', name: 'Paulinho Fernando', document: '665.410.503-68', email: 'p@x.com', phone: '11999990000', address: 'Rua A, 10' } as unknown as Client;
  const parts = [{ id: 'p1', code: '1700', name: 'Display para o MC PRO' }] as unknown as Part[];
  const decode = (b64: string) => atob(b64);

  it('gera um PDF válido com cliente, peças, serviço, total e técnico (sem print de tela)', async () => {
    const { fileName, base64 } = await buildQuotePdf({ order, client, parts, technician: technicianFor('x@y.com'), issuedAt: new Date('2026-12-10T12:00:00') });
    const raw = decode(base64);
    expect(fileName).toBe('orcamento-OS-2026-0261.pdf');
    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(raw).toContain('OS-2026-0261');
    expect(raw).toContain('Paulinho Fernando');
    expect(raw).toContain('Display para o MC PRO');
    expect(raw).toContain('Troca do display e testes');
    expect(raw).toContain('Jonathan Ferreira do Nascimento');
    expect(raw.length).toBeLessThan(200_000);
    // O servidor aceita o que o gerador produz.
    expect(pdfAttachment({ arquivo_nome: fileName, arquivo_base64: base64 }, order.id).arquivo_nome).toBe(fileName);
  });

  it('muitos itens viram várias páginas, sem estourar', async () => {
    const items = Array.from({ length: 70 }, (_, i) => ({ partId: 'p1', quantity: 1, unitPrice: i + 1 }));
    const { base64 } = await buildQuotePdf({ order: { ...order, items } as ServiceOrder, client, parts, technician: technicianFor(null) });
    expect((decode(base64).match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  });

  it('textos fora do alfabeto do PDF não quebram o arquivo, e o nome do arquivo é seguro', () => {
    expect(pdfSafe('Ação 🚀 ok – “x”')).toBe('Ação ? ok – “x”');
    expect(quotePdfFileName('OS/2026 0261')).toBe('orcamento-OS_2026_0261.pdf');
    expect(technicianFor('assistenciatecnica@mcistore.com.br').name).toBe('Pietro de Jesus Felix');
  });
});

describe('NF devolvida pelo faturamento (consulta do XML pelo id_externo)', () => {
  const XML = '<?xml version="1.0"?><nfeProc><NFe/></nfeProc>';
  const b64 = (s: string) => Buffer.from(s).toString('base64');
  const found = { ok: true, id_externo: 'OS-2026-0262-ORC', status: 'faturado', nf_numero: '1234', xml_nome: 'nfe-1234.xml', xml_base64: b64(XML) };

  it('só aceita o id no formato <OS>-ORC e descobre a OS', () => {
    expect(consultTarget('OS-2026-0262-ORC')).toEqual({ idExterno: 'OS-2026-0262-ORC', orderId: 'OS-2026-0262' });
    for (const bad of ['', 'OS-2026-0262', 'OS-2026-0262-NFE-123', '-ORC', 'OS 1; drop-ORC', undefined, 42]) expect(() => consultTarget(bad)).toThrow(BillingInputError);
  });

  it('200 com XML: devolve número, nome e o XML; 404 "anexado: false" é só "ainda não tem"', () => {
    const ok = interpretConsult(200, found, 'OS-2026-0262-ORC');
    expect(ok).toMatchObject({ http: 200, body: { ok: true, found: true, nfNumero: '1234', xmlNome: 'nfe-1234.xml', xmlBase64: b64(XML), faturamentoStatus: 'faturado' } });
    expect(interpretConsult(200, { ...found, xml_base64: `data:application/xml;base64,${b64(XML)}`, xml_nome: '../x.XML' }, 'OS-1-ORC').body).toMatchObject({ xmlBase64: b64(XML), xmlNome: '.._x.xml' });
    expect(interpretConsult(404, { ok: false, anexado: false, status: 'pendente' }, 'OS-1-ORC')).toEqual({ http: 200, body: { ok: true, found: false, pending: true, faturamentoStatus: 'pendente' } });
    expect(interpretConsult(200, { ok: true, status: 'pendente' }, 'OS-1-ORC').body).toMatchObject({ found: false, pending: true });
  });

  it('orçamento inexistente lá, segredo errado, falha dele e arquivo estranho viram erros claros', () => {
    expect(interpretConsult(404, { error: 'Orçamento não encontrado.' }, 'OS-1-ORC')).toEqual({ http: 422, body: { ok: false, error: 'Orçamento não encontrado.' } });
    expect(interpretConsult(401, {}, 'OS-1-ORC').body.error).toMatch(/segredo/);
    expect(JSON.stringify(interpretConsult(401, {}, 'OS-1-ORC'))).not.toMatch(/x-webhook/i);
    expect(interpretConsult(500, { error: 'banco caiu' }, 'OS-1-ORC')).toMatchObject({ http: 502 });
    expect(interpretConsult(500, { error: 'banco caiu' }, 'OS-1-ORC').body.error).toMatch(/500.*banco caiu/);
    expect(interpretConsult(200, { ...found, xml_base64: 'não é base64!' }, 'OS-1-ORC').body.error).toMatch(/corrompido/);
    expect(interpretConsult(200, { ...found, xml_base64: b64('%PDF-1.4 isto é pdf') }, 'OS-1-ORC').body.error).toMatch(/não parece um XML/);
    expect(interpretConsult(200, { ...found, xml_base64: b64('<a>' + 'x'.repeat(3_300_000) + '</a>') }, 'OS-1-ORC').body.error).toMatch(/grande demais/);
  });

  it('a equipe consulta com o segredo no header; o nº da nota só guarda dígitos', async () => {
    const seen: any[] = [];
    const out = await call({ forward: async (m, u, s) => { seen.push({ m, u, s }); return { status: 200, json: { ...found, nf_numero: 'NF 12-34' } }; } }, { method: 'GET', url: '/api/faturamento?id_externo=OS-2026-0262-ORC' });
    expect(out.status).toBe(200);
    expect(out.json).toMatchObject({ ok: true, found: true, nfNumero: '1234' });
    expect(seen[0]).toEqual({ m: 'GET', u: 'https://fat.example/api/assistencia-nota?id_externo=OS-2026-0262-ORC', s: 'S3CRET' });
  });

  it('atendente consulta; cliente não; id ruim = 400; OS que a pessoa não enxerga = 404; teste de conexão segue só do admin', async () => {
    const url = '/api/faturamento?id_externo=OS-2026-0262-ORC';
    expect((await call({ authorize: async () => ({ role: 'atendente' }), forward: async () => ({ status: 200, json: found }) }, { method: 'GET', url })).status).toBe(200);
    expect((await call({ authorize: async () => ({ role: 'cliente' }) }, { method: 'GET', url })).status).toBe(403);
    const bad = await call({}, { method: 'GET', url: '/api/faturamento?id_externo=OS-1' });
    expect(bad.status).toBe(400); expect(bad.forwarded).toHaveLength(0);
    const none = await call({ orderStatus: async () => null }, { method: 'GET', url });
    expect(none.status).toBe(404); expect(none.forwarded).toHaveLength(0);
    expect((await call({ authorize: async () => ({ role: 'tecnico' }) }, { method: 'GET' })).status).toBe(403);
  });

  it('ainda sem XML: 200 "pending"; falha de rede: 502 com o motivo', async () => {
    const url = '/api/faturamento?id_externo=OS-2026-0262-ORC';
    const p = await call({ forward: async () => ({ status: 404, json: { ok: false, anexado: false } }) }, { method: 'GET', url });
    expect(p.status).toBe(200); expect(p.json).toMatchObject({ ok: true, found: false, pending: true });
    const down = await call({ forward: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } }); } }, { method: 'GET', url });
    expect(down.status).toBe(502); expect(down.json.error).toMatch(/ETIMEDOUT/);
  });
});
