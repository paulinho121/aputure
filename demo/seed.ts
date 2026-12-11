/** Dados fictícios do modo demo. Nada aqui vem do banco real. */
const day = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * day).toISOString();

export const brands = [
  { id: 'b1', name: 'Aputure', logo_url: '/aputure-logo.png', warranty_months: 12 },
  { id: 'b2', name: 'Amaran', logo_url: null, warranty_months: 12 },
  { id: 'b3', name: 'Creamsource', logo_url: '/creamsource-logo.png', warranty_months: 24 },
  { id: 'b4', name: 'Astera', logo_url: '/astera-logo.png', warranty_months: 24 },
];

const partDefs: [string, string, string, number, number, number, string, string][] = [
  // nome, código, categoria, qtd, mín, preço, local, marca
  ['Fonte 24V LS 600d', 'AP-PS-600', 'Fonte', 14, 4, 890, 'A1-02', 'b1'],
  ['Placa LED LS 600d Pro', 'AP-LED-600', 'Placa LED', 3, 4, 2450, 'A1-04', 'b1'],
  ['Ventoinha 80mm', 'AP-FAN-80', 'Refrigeração', 22, 8, 65, 'A2-01', 'b1'],
  ['Controlador Principal 300x', 'AP-CTL-300', 'Controlador', 5, 3, 1380, 'A1-05', 'b1'],
  ['Cabo de Energia 5m', 'AP-CAB-5', 'Cabos', 40, 10, 48, 'B1-01', 'b1'],
  ['Yoke Suporte 300d', 'AP-YOKE-300', 'Mecânica', 9, 3, 320, 'B2-03', 'b1'],
  ['Display OLED 300x', 'AP-OLED-300', 'Display', 2, 3, 410, 'A1-07', 'b1'],
  ['Conector XLR 4 pinos', 'AP-XLR4', 'Conectores', 60, 20, 22, 'B1-04', 'b1'],
  ['Fonte 24V 120d II', 'AM-PS-120', 'Fonte', 11, 4, 540, 'C1-01', 'b2'],
  ['Placa LED 200x S', 'AM-LED-200', 'Placa LED', 6, 3, 1190, 'C1-02', 'b2'],
  ['Refletor 35°', 'AM-REF-35', 'Óptica', 18, 6, 140, 'C2-01', 'b2'],
  ['Ventoinha 60mm', 'AM-FAN-60', 'Refrigeração', 4, 6, 52, 'C2-02', 'b2'],
  ['Bateria V-Mount adaptador', 'AM-VM', 'Energia', 7, 3, 260, 'C2-04', 'b2'],
  ['Módulo LED XT 26', 'CS-LED-XT26', 'Placa LED', 8, 3, 3200, 'D1-01', 'b3'],
  ['Driver 48V XT', 'CS-DRV-48', 'Fonte', 5, 2, 1750, 'D1-03', 'b3'],
  ['Difusor Softbox XT', 'CS-DIF-XT', 'Óptica', 12, 4, 380, 'D2-01', 'b3'],
  ['Placa Controle Titan', 'AS-CTL-TT', 'Controlador', 1, 2, 2890, 'E1-01', 'b4'],
  ['Tubo Titan 1m', 'AS-TUBE-1', 'Mecânica', 15, 5, 950, 'E1-03', 'b4'],
  ['Bateria Titan', 'AS-BAT-TT', 'Energia', 10, 4, 640, 'E2-01', 'b4'],
  ['Parafuso M4 (kit 50)', 'GE-M4-50', 'Fixação', 90, 30, 15, 'F1-01', 'b1'],
];
// NCM por categoria (valores de exemplo) e SKU do fabricante derivado do código interno.
const NCM_BY_CATEGORY: Record<string, string> = {
  Fonte: '85044090', 'Placa LED': '85395000', Display: '85371090', Conectores: '85366990', Óptica: '90021900',
  Refrigeração: '84145990', Energia: '85076000', Controlador: '85371090', Mecânica: '76169900', Fixação: '73181500', Cabos: '85444900',
};
export const parts = partDefs.map(([name, code, category, quantity, min_stock, price, location, brand_id], i) => ({
  id: `p${i + 1}`, name, code: `MCI-${String(i + 1).padStart(4, '0')}`, sku_manufacturer: code, ncm: NCM_BY_CATEGORY[category as string] ?? '85299090',
  cost: Math.round((price as number) * 0.62 * 100) / 100,
  category, quantity, min_stock, price, location, brand_id,
  units_per_package: 1, image_url: null, manufacturer: null,
}));

export const clients = [
  { id: 'c1', name: 'Estúdio Luz & Cena Ltda', document: '12.345.678/0001-90', email: 'contato@luzecena.com.br', phone: '(11) 98765-4321', address: 'Rua Augusta, 1200, São Paulo - SP', city: 'São Paulo', state: 'SP', zip_code: '01304-001', street: 'Rua Augusta', number: '1200', neighborhood: 'Consolação' },
  { id: 'c2', name: 'Marina Albuquerque', document: '123.456.789-09', email: 'marina.alb@email.com', phone: '(21) 99888-1122', address: 'Av. Atlântica, 500, Rio de Janeiro - RJ', city: 'Rio de Janeiro', state: 'RJ' },
  { id: 'c3', name: 'Cine Produtora Horizonte', document: '98.765.432/0001-10', email: 'tec@horizonte.tv', phone: '(31) 3344-5566', address: 'Rua da Bahia, 90, Belo Horizonte - MG', city: 'Belo Horizonte', state: 'MG' },
  { id: 'c4', name: 'Rafael Tonelli', document: '987.654.321-00', email: 'rafael@tonelli.foto', phone: '(41) 99777-3030', address: 'Rua XV, 45, Curitiba - PR', city: 'Curitiba', state: 'PR' },
  { id: 'c5', name: 'Locadora Foco Alto', document: '45.678.912/0001-33', email: 'locacao@focoalto.com', phone: '(11) 4002-8922', address: 'Av. Paulista, 2000, São Paulo - SP', city: 'São Paulo', state: 'SP' },
  { id: 'c6', name: 'Beatriz Nogueira', document: '321.654.987-11', email: 'bia.nog@email.com', phone: '(51) 98123-4567', address: 'Rua Padre Chagas, 12, Porto Alegre - RS', city: 'Porto Alegre', state: 'RS' },
];

type O = [string, string, string, string, number, string, number, number, number, string, string, [string, number, number][]];
const orderDefs: O[] = [
  // id, cliente, modelo, status, dias atrás, tipo, mão de obra, frete, desconto %, defeito, laudo, itens[partId, qtd, preço]
  ['OS-2026-0001', 'c1', 'LS 600d Pro', 'Recebido', 0, 'Paid', 0, 0, 0, 'Não liga, sem resposta no controle.', '', []],
  ['OS-2026-0002', 'c2', 'LS 300x', 'Em Análise', 1, 'Paid', 0, 0, 0, 'Ventoinha com ruído alto e desliga por temperatura.', '', []],
  ['OS-2026-0003', 'c3', 'Amaran 200x S', 'Aguardando Aprovação', 2, 'Paid', 180, 45, 10, 'Intensidade oscila.', 'Placa LED com pontos queimados. Recomendada troca.', [['p10', 1, 1190], ['p12', 1, 52]]],
  ['OS-2026-0004', 'c1', 'LS 600d', 'Em Reparo', 4, 'Paid', 220, 0, 5, 'Fonte estala ao ligar.', 'Fonte substituída; testes de carga em andamento.', [['p1', 1, 890]]],
  ['OS-2026-0005', 'c5', 'Titan Tube', 'Aguardando Peça', 6, 'Warranty', 0, 0, 0, 'Pixels apagados no segmento 3.', 'Aguardando placa de controle importada.', [['p17', 1, 2890]]],
  ['OS-2026-0006', 'c4', 'LS 300d II', 'Pronto', 9, 'Paid', 150, 38, 0, 'Display apagado.', 'Display OLED trocado.', [['p7', 1, 410]]],
  ['OS-2026-0007', 'c6', 'Amaran 100x', 'Entregue', 15, 'Paid', 120, 30, 0, 'Não carrega bateria.', 'Adaptador V-Mount substituído.', [['p13', 1, 260]]],
  ['OS-2026-0008', 'c3', 'XT26', 'Entregue', 22, 'Paid', 400, 0, 8, 'Cor desbalanceada.', 'Módulo LED trocado e recalibrado.', [['p14', 1, 3200], ['p16', 1, 380]]],
  ['OS-2026-0009', 'c5', 'LS 600d Pro', 'Pronto', 3, 'Warranty', 0, 0, 0, 'Ventoinha travada.', 'Ventoinhas substituídas em garantia.', [['p3', 2, 65]]],
  ['OS-2026-0010', 'c2', 'LS 300x', 'Devolução', 12, 'Paid', 0, 0, 0, 'Orçamento recusado pelo cliente.', 'Equipamento devolvido sem reparo.', []],
  ['OS-2026-0011', 'c1', 'Amaran 120d II', 'Entregue', 35, 'Paid', 200, 40, 0, 'Fonte queimada.', 'Fonte trocada.', [['p9', 1, 540]]],
  ['OS-2026-0012', 'c4', 'LS 600d', 'Entregue', 48, 'Paid', 90, 0, 0, 'Cabo de energia danificado.', 'Cabo substituído.', [['p5', 1, 48]]],
  ['OS-2026-0013', 'c6', 'Titan Tube', 'Em Reparo', 5, 'Paid', 260, 55, 0, 'Bateria não segura carga.', 'Bateria substituída; teste de autonomia.', [['p19', 1, 640]]],
  // Fila de manutenção: a ordem é a de APROVAÇÃO (0014, 0015, 0016), não a de entrada.
  ['OS-2026-0014', 'c2', 'Amaran 200d', 'Aguardando Manutenção', 8, 'Paid', 160, 0, 0, 'Liga e desliga sozinha.', 'Fonte com capacitores estufados. Orçamento aprovado.', [['p1', 1, 890]]],
  ['OS-2026-0015', 'c4', 'LS 300x', 'Aguardando Manutenção', 10, 'Paid', 180, 40, 0, 'Display sem imagem.', 'Display OLED a trocar. Orçamento aprovado.', [['p7', 1, 410]]],
  ['OS-2026-0016', 'c1', 'Amaran 100x', 'Aguardando Manutenção', 4, 'Warranty', 0, 0, 0, 'Não acende após queda.', 'Garantia aprovada.', []],
];
/** Envio ao cliente já registrado (código de rastreio): dias atrás, transportadora, código. */
const shippedDefs: Record<string, [number, string, string, number]> = {
  'OS-2026-0009': [1, 'Correios', 'AA123456789BR', 3],
  'OS-2026-0007': [14, 'Jadlog', '10000234567', -10],
};
/** Dias atrás em que o orçamento foi aprovado (quem já passou pela aprovação). */
const approvedAgo: Record<string, number> = {
  'OS-2026-0004': 3, 'OS-2026-0005': 5, 'OS-2026-0013': 4, 'OS-2026-0014': 5, 'OS-2026-0015': 2, 'OS-2026-0016': 1,
};
export const service_orders = orderDefs.map(([id, client_id, model, status, d, service_type, labor_cost, shipping_cost, discount, fault, report], i) => ({
  id, client_id, model, status, service_type, labor_cost, shipping_cost, discount,
  approved_at: approvedAgo[id] != null ? ago(approvedAgo[id]) : null,
  shipping_carrier: shippedDefs[id]?.[1] ?? null, shipping_tracking_code: shippedDefs[id]?.[2] ?? null, shipping_tracking_url: null,
  shipped_at: shippedDefs[id] ? ago(shippedDefs[id][0]) : null,
  delivery_eta: shippedDefs[id] ? new Date(Date.now() + shippedDefs[id][3] * day).toISOString().slice(0, 10) : null,
  serial_number: `SN${(48210 + i * 37).toString()}`, condition: 'Usado, riscos leves', fault_description: fault,
  accessories: i % 2 ? ['Cabo de energia'] : ['Cabo de energia', 'Case'], entry_date: ago(d), created_at: ago(d),
  labor_description: labor_cost ? 'Diagnóstico, reparo e testes de bancada' : '', shipping_method: shipping_cost ? 'Sedex' : null,
  technical_report: report, photos: [], payment_method: null, payment_proof_url: null, invoice_number: null,
  stock_deducted: ['Em Reparo', 'Pronto', 'Entregue', 'Aguardando Peça', 'Aguardando Manutenção'].includes(status),
  tracking_token: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
}));
export const service_order_items = orderDefs.flatMap(([id, , , , , , , , , , , items], i) =>
  items.map(([part_id, quantity, unit_price], j) => ({
    id: `soi-${i}-${j}`, service_order_id: id, part_id, quantity, unit_price: String(unit_price),
    // Já confirmadas na bancada: OS concluídas/entregues e a que está em reparo há mais tempo; a OS-0013 fica por confirmar (para testar a bancada).
    consumed_qty: ['Pronto', 'Entregue'].includes(orderDefs[i][3] as string) || (orderDefs[i][3] === 'Em Reparo' && id !== 'OS-2026-0013') ? quantity : 0,
  })));

export const purchase_orders = [
  { id: 'OC-2026-0001', client_id: 'c5', entry_date: ago(2), created_at: ago(2), status: 'Pendente', total_amount: 1330, payment_method: 'PIX', discount_percentage: 5, shipping_cost: 65, shipping_type: 'Transportadora', stock_deducted: false },
  { id: 'OC-2026-0002', client_id: 'c3', entry_date: ago(8), created_at: ago(8), status: 'Pago', total_amount: 3200, payment_method: 'Cartão de Crédito (3x)', discount_percentage: 0, shipping_cost: 0, shipping_type: 'Retirada', stock_deducted: true },
  { id: 'OC-2026-0003', client_id: 'c1', entry_date: ago(20), created_at: ago(20), status: 'Entregue', total_amount: 540, payment_method: 'PIX', discount_percentage: 0, shipping_cost: 0, shipping_type: 'Retirada', stock_deducted: true },
];
export const purchase_order_items = [
  { id: 'poi1', purchase_order_id: 'OC-2026-0001', part_id: 'p3', quantity: 10, unit_price: '65' },
  { id: 'poi2', purchase_order_id: 'OC-2026-0001', part_id: 'p5', quantity: 10, unit_price: '48' },
  { id: 'poi3', purchase_order_id: 'OC-2026-0002', part_id: 'p14', quantity: 1, unit_price: '3200' },
  { id: 'poi4', purchase_order_id: 'OC-2026-0003', part_id: 'p9', quantity: 1, unit_price: '540' },
];

export const settings = [{ id: 'global', tech_name: 'MCI Assistência Técnica', tech_email: 'tecnico@mci.example', tech_phone: '5511999990000' }];
// Três pessoas para testar os perfis: troque em "Entrar como" (menu lateral, só no modo demo).
export const profiles = [
  { id: 'demo-user', email: 'demo@mci.example', full_name: 'Técnico Demo', role: 'admin', is_master: true },
  { id: 'demo-tec', email: 'carlos@mci.example', full_name: 'Carlos Técnico', role: 'tecnico', is_master: false },
  { id: 'demo-bal', email: 'ana@mci.example', full_name: 'Ana (balcão)', role: 'atendente', is_master: false },
  { id: 'demo-alm', email: 'jose@mci.example', full_name: 'José (almoxarife)', role: 'almoxarife', is_master: false },
  { id: 'demo-cli', email: 'marina@cliente.example', full_name: 'Marina Albuquerque', role: 'cliente', is_master: false, phone: '(11) 99999-0000' },
  { id: 'demo-other', email: 'roberto@cliente.example', full_name: 'Roberto Lima', role: 'cliente', is_master: false },
];

export const storageFiles = [
  { name: 'Manual_LS600d.pdf', id: 'f1', created_at: ago(30), metadata: { size: 4_200_000, mimetype: 'application/pdf' } },
  { name: 'Firmware_300x_v2.1.zip', id: 'f2', created_at: ago(12), metadata: { size: 18_500_000, mimetype: 'application/zip' } },
  { name: 'Esquema_Fonte_24V.png', id: 'f3', created_at: ago(5), metadata: { size: 820_000, mimetype: 'image/png' } },
];

// ---------- Fase 4: roteiros, etapas, histórico e extrato ----------
type TS = { phase: string; title: string; hint?: string; required?: boolean };
const geral: TS[] = [
  { phase: 'Diagnóstico', title: 'Inspeção visual externa e conferência de acessórios', hint: 'Fotografe avarias antes de abrir.' },
  { phase: 'Diagnóstico', title: 'Teste de energização e reprodução do defeito', hint: 'Anote tensão de entrada e comportamento.' },
  { phase: 'Diagnóstico', title: 'Medição de tensões da fonte/driver', hint: 'Compare entrada e saída com o esperado.' },
  { phase: 'Diagnóstico', title: 'Verificação de controladora, display e conectores' },
  { phase: 'Diagnóstico', title: 'Teste de ventoinhas e temperatura' },
  { phase: 'Diagnóstico', title: 'Defeito confirmado registrado no laudo técnico' },
  { phase: 'Reparo', title: 'Abertura do equipamento com registro fotográfico' },
  { phase: 'Reparo', title: 'Troca ou reparo das peças aprovadas no orçamento' },
  { phase: 'Reparo', title: 'Limpeza interna e reaperto de conexões' },
  { phase: 'Reparo', title: 'Atualização de firmware', hint: 'Se houver versão nova disponível.', required: false },
  { phase: 'Testes', title: 'Teste de potência e brilho em todos os níveis' },
  { phase: 'Testes', title: 'Teste de temperatura de cor, cores e controles (DMX / app)' },
  { phase: 'Testes', title: 'Burn-in: ligado sob carga por pelo menos 30 minutos' },
  { phase: 'Testes', title: 'Verificação de ruído e ventilação' },
  { phase: 'Entrega', title: 'Fechamento e aperto de todos os parafusos' },
  { phase: 'Entrega', title: 'Limpeza externa e embalagem' },
  { phase: 'Entrega', title: 'Conferência dos acessórios recebidos' },
  { phase: 'Entrega', title: 'Laudo técnico final preenchido' },
];
export const repair_templates = [
  { id: 'tpl1', name: 'Reparo geral — iluminador LED', description: 'Roteiro completo: diagnóstico, reparo, testes finais e entrega.', steps: geral, created_at: ago(90), updated_at: ago(90) },
  { id: 'tpl2', name: 'Troca de fonte / driver', description: 'Para equipamentos que não ligam ou oscilam por problema na alimentação.', created_at: ago(90), updated_at: ago(90),
    steps: [
      { phase: 'Diagnóstico', title: 'Inspeção visual e teste de energização' }, { phase: 'Diagnóstico', title: 'Medição de tensões na fonte/driver' },
      { phase: 'Reparo', title: 'Substituição da fonte/driver' }, { phase: 'Reparo', title: 'Conferência de conectores e aterramento' },
      { phase: 'Testes', title: 'Teste de potência máxima por 30 minutos' }, { phase: 'Testes', title: 'Teste de oscilação em brilho baixo (flicker)' },
      { phase: 'Entrega', title: 'Fechamento, limpeza e laudo técnico' },
    ] },
  { id: 'tpl3', name: 'Revisão e limpeza preventiva', description: 'Manutenção sem defeito específico.', created_at: ago(90), updated_at: ago(90),
    steps: [
      { phase: 'Diagnóstico', title: 'Inspeção visual e teste de funcionamento' }, { phase: 'Reparo', title: 'Limpeza interna (ventilação, dissipadores, conectores)' },
      { phase: 'Reparo', title: 'Verificação de parafusos, cabos e conectores' }, { phase: 'Testes', title: 'Teste de brilho, cor e ventilação' },
      { phase: 'Entrega', title: 'Fechamento, limpeza externa e laudo técnico' },
    ] },
];

// quantas etapas já feitas, por OS (as que não estão aqui não têm roteiro ainda)
const progress: Record<string, number> = { 'OS-2026-0004': 11, 'OS-2026-0013': 7, 'OS-2026-0006': 18, 'OS-2026-0009': 18, 'OS-2026-0005': 8 };
export const repair_steps = Object.entries(progress).flatMap(([order_id, doneN]) =>
  geral.map((s, i) => ({
    id: `st-${order_id}-${i}`, order_id, position: i + 1, phase: s.phase, title: s.title, hint: s.hint ?? null,
    required: s.required !== false, visible_to_client: true, done: i < doneN,
    done_at: i < doneN ? ago(4 - Math.min(3, Math.floor(i / 6))) : null, done_by: i < doneN ? 'demo-user' : null,
    done_by_name: i < doneN ? 'demo@mci.example' : null,
    note: order_id === 'OS-2026-0004' && i === 2 ? 'Fonte com capacitor estufado; trocar o módulo inteiro.' : null,
    created_at: ago(5),
  })));

const ev = (order_id: string, kind: string, summary: string, d: number, data: object = {}) => ({
  id: `ev-seed-${order_id}-${kind}-${d}-${summary.length}`, order_type: 'service', order_id, kind, summary, data,
  actor_name: 'demo@mci.example', created_at: ago(d),
});
export const order_events = [
  ev('OS-2026-0004', 'created', 'OS criada', 4), ev('OS-2026-0004', 'status', 'Status: Recebido → Em Análise', 4, { from: 'Recebido', to: 'Em Análise' }),
  ev('OS-2026-0004', 'status', 'Status: Em Análise → Aguardando Aprovação', 3.5, { from: 'Em Análise', to: 'Aguardando Aprovação' }),
  ev('OS-2026-0004', 'notified', 'Mensagem enviada ao cliente (WhatsApp)', 3.4),
  ev('OS-2026-0004', 'status', 'Status: Aguardando Aprovação → Em Reparo', 3, { from: 'Aguardando Aprovação', to: 'Em Reparo' }),
  ev('OS-2026-0004', 'stock', 'Peças baixadas do estoque', 3), ev('OS-2026-0004', 'steps', 'Roteiro aplicado: Reparo geral — iluminador LED (18 etapas)', 2.9),
  ev('OS-2026-0004', 'note', 'Cliente pediu urgência: evento no fim de semana.', 2.5),
  ev('OS-2026-0013', 'created', 'OS criada', 5), ev('OS-2026-0013', 'status', 'Status: Recebido → Em Reparo', 4, { from: 'Recebido', to: 'Em Reparo' }),
  ev('OS-2026-0001', 'created', 'OS criada', 0),
];
export const stock_movements = parts.map((p) => ({
  id: `mv-${p.id}`, part_id: p.id, part_name: p.name, part_code: p.code, delta: p.quantity, balance_after: p.quantity,
  reason: 'initial', ref_id: null, note: null, actor_name: 'demo@mci.example', created_at: ago(60),
}));

// ---------- Fase 5: tempo de trabalho e fotos ----------
const hours = (h: number) => h * 3_600_000;
const sess = (id: string, order_id: string, user_id: string, user_name: string, startAgo: number, durH: number) => ({
  id, order_id, user_id, user_name, started_at: ago(startAgo), ended_at: new Date(Date.now() - startAgo * day + hours(durH)).toISOString(),
});
export const work_sessions = [
  sess('ws1', 'OS-2026-0004', 'demo-tec', 'Carlos Técnico', 3, 1.5), sess('ws2', 'OS-2026-0004', 'demo-tec', 'Carlos Técnico', 2, 2.25),
  sess('ws3', 'OS-2026-0004', 'demo-user', 'Técnico Demo', 1, 0.75), sess('ws4', 'OS-2026-0013', 'demo-tec', 'Carlos Técnico', 1, 3),
  // Cronômetro aberto: aparece em "Na bancada agora" no painel da TV.
  { id: 'ws-open', order_id: 'OS-2026-0013', user_id: 'demo-tec', user_name: 'Carlos Técnico', started_at: new Date(Date.now() - 42 * 60_000).toISOString(), ended_at: null },
  sess('ws5', 'OS-2026-0006', 'demo-user', 'Técnico Demo', 6, 4), sess('ws6', 'OS-2026-0009', 'demo-tec', 'Carlos Técnico', 5, 2.5),
];

// Miniaturas de mentira (SVG) só para o modo demo.
const svg = (label: string, c1: string, c2: string) =>
  'data:image/svg+xml;utf8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="640" height="480" fill="url(#g)"/><rect x="170" y="150" width="300" height="180" rx="14" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="6"/><circle cx="260" cy="240" r="34" fill="#fff" fill-opacity=".55"/><rect x="320" y="215" width="110" height="14" rx="7" fill="#fff" fill-opacity=".55"/><rect x="320" y="245" width="70" height="14" rx="7" fill="#fff" fill-opacity=".4"/><text x="320" y="410" font-family="sans-serif" font-size="30" fill="#fff" text-anchor="middle">${label}</text></svg>`,
  );
export const repair_photos = [
  { id: 'ph1', order_id: 'OS-2026-0004', step_id: null, path: 'OS-2026-0004/ph1.jpg', thumb: svg('Entrada do equipamento', '#475569', '#1e293b'), caption: 'Entrada do equipamento', visible_to_client: true, created_by_name: 'carlos@mci.example', created_at: ago(4) },
  { id: 'ph2', order_id: 'OS-2026-0004', step_id: 'st-OS-2026-0004-2', path: 'OS-2026-0004/ph2.jpg', thumb: svg('Capacitor estufado', '#b45309', '#7c2d12'), caption: 'Capacitor estufado na fonte', visible_to_client: true, created_by_name: 'carlos@mci.example', created_at: ago(3) },
  { id: 'ph3', order_id: 'OS-2026-0004', step_id: null, path: 'OS-2026-0004/ph3.jpg', thumb: svg('Medição interna', '#0f766e', '#134e4a'), caption: 'Medições (interna)', visible_to_client: false, created_by_name: 'demo@mci.example', created_at: ago(2.5) },
];

// ---------- Fase 6: contas de cliente e garantia ----------
const dateAgo = (d: number) => new Date(Date.now() - d * day).toISOString().slice(0, 10);
const addM = (iso: string, m: number) => { const d = new Date(iso + 'T12:00:00'); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10); };
const reg = (id: string, owner: string, name: string, brand: string, model: string, serial: string, boughtDaysAgo: number, status: string, extra: Record<string, unknown> = {}) => ({
  id, owner_id: owner, brand, model, serial_number: serial, serial_norm: serial.replace(/\s+/g, '').toUpperCase(),
  purchase_date: dateAgo(boughtDaysAgo), store: 'Loja Parceira', invoice_number: String(1000 + id.length * 37), invoice_key: null,
  invoice_path: `${owner}/${id}.jpg`, customer_name: name, customer_phone: '(11) 99999-0000', customer_email: null, customer_document: null,
  status, reject_reason: null, warranty_months: null, warranty_end: null, reviewed_by: null, reviewed_by_name: null, reviewed_at: null,
  created_at: ago(Math.min(boughtDaysAgo, 3)), ...extra,
});
export const product_registrations = [
  reg('r1', 'demo-cli', 'Marina Albuquerque', 'Aputure', 'LS 600d Pro', 'AP600D-2201', 120, 'approved', { warranty_months: 12, warranty_end: addM(dateAgo(120), 12), reviewed_by_name: 'ana@mci.example', reviewed_at: ago(110) }),
  reg('r2', 'demo-cli', 'Marina Albuquerque', 'Amaran', '200x S', 'AM200XS-7788', 400, 'approved', { warranty_months: 12, warranty_end: addM(dateAgo(400), 12), reviewed_by_name: 'ana@mci.example', reviewed_at: ago(390) }),
  reg('r3', 'demo-cli', 'Marina Albuquerque', 'Astera', 'Titan Tube', 'ASTT-5521', 2, 'pending'),
  reg('r4', 'demo-cli', 'Marina Albuquerque', 'Aputure', 'MC Pro', 'APMC-9910', 30, 'rejected', { reject_reason: 'A nota fiscal está ilegível; envie uma foto mais nítida', reviewed_by_name: 'ana@mci.example', reviewed_at: ago(1) }),
  reg('r5', 'demo-other', 'Roberto Lima', 'Creamsource', 'Vortex 8', 'CSV8-3344', 1, 'pending', { customer_phone: '(21) 98888-1111' }),
  reg('r6', 'demo-other', 'Roberto Lima', 'Aputure', 'LS 300x', 'SN48654', 200, 'approved', { warranty_months: 12, warranty_end: addM(dateAgo(200), 12), reviewed_by_name: 'ana@mci.example', reviewed_at: ago(190) }),
];

// ---------- Fase 7: gestão (pedidos de peças e dados para os relatórios) ----------
const pr = (id: string, order_id: string, status: string, items: object[], reqAgo: number, extra: Record<string, unknown> = {}) => ({
  id, order_id, portal_ref: null, status, items, tracking_code: null, carrier: null, eta: null, notes: null,
  requested_at: ago(reqAgo), approved_at: null, shipped_at: null, received_at: null, created_by_name: 'ana@mci.example', ...extra,
});
export const warranty_part_requests = [
  pr('wp1', 'OS-2026-0005', 'shipped', [{ code: 'AST-PX-03', name: 'Módulo de pixels segmento 3', qty: 1 }], 9,
    { portal_ref: 'RMA-24017', approved_at: ago(7), shipped_at: ago(5), tracking_code: 'BR908877665DE', carrier: 'DHL', eta: dateAgo(1) }),
  pr('wp2', 'OS-2026-0009', 'received', [{ code: 'AP-FAN-600', name: 'Ventoinha 600d', qty: 2 }], 14,
    { portal_ref: 'RMA-23988', approved_at: ago(12), shipped_at: ago(10), received_at: ago(5), tracking_code: 'BR123400099DE', carrier: 'DHL' }),
  pr('wp3', 'OS-2026-0004', 'requested', [{ name: 'Placa driver LED', qty: 1 }], 1, { notes: 'Aguardando aprovação da Aputure' }),
];

// Conclusões e consumo de peças: dão números reais aos relatórios de serviços e estoque.
export const completion_events = [
  ev('OS-2026-0009', 'status', 'Status: Em Reparo → Pronto', 3, { from: 'Em Reparo', to: 'Pronto' }),
  ev('OS-2026-0011', 'status', 'Status: Em Reparo → Pronto', 36, { from: 'Em Reparo', to: 'Pronto' }),
  ev('OS-2026-0011', 'status', 'Status: Pronto → Entregue', 35, { from: 'Pronto', to: 'Entregue' }),
  ev('OS-2026-0012', 'status', 'Status: Em Reparo → Pronto', 12, { from: 'Em Reparo', to: 'Pronto' }),
  ev('OS-2026-0012', 'status', 'Status: Pronto → Entregue', 10, { from: 'Pronto', to: 'Entregue' }),
];
const out = (id: string, partId: string, delta: number, reason: string, refId: string | null, d: number) => {
  const p = parts.find((x) => x.id === partId)!;
  return { id, part_id: partId, part_name: p.name, part_code: p.code, delta, balance_after: p.quantity, reason, ref_id: refId, note: null, actor_name: 'demo@mci.example', created_at: ago(d) };
};
export const extra_movements = [
  out('mvx1', 'p3', -2, 'service_order', 'OS-2026-0009', 3), out('mvx2', 'p9', -1, 'service_order', 'OS-2026-0011', 35),
  out('mvx3', 'p5', -3, 'service_order', 'OS-2026-0012', 12), out('mvx4', 'p5', -2, 'service_order', 'OS-2026-0013', 4),
  out('mvx5', 'p19', -1, 'service_order', 'OS-2026-0013', 4), out('mvx6', 'p3', -1, 'manual', null, 8),
  out('mvx7', 'p5', 4, 'return', 'OS-2026-0020', 2),
];

// ---------- Fase 8: recebimento de mercadoria ----------
const rcItem = (id: string, receipt_id: string, partId: string, qty: number, unit_cost: number) => {
  const p = parts.find((x) => x.id === partId)!;
  return { id, receipt_id, part_id: partId, part_name: p.name, part_code: p.code, qty, unit_cost };
};
export const goods_receipts = [
  { id: 'gr1', number: 'ENT-2026-0001', supplier: 'Aputure Brasil', invoice_number: '48211', invoice_key: null, received_on: dateAgo(14), notes: 'Reposição mensal', total_cost: 1240, created_by_name: 'demo@mci.example', created_at: ago(14), voided_at: null, voided_by_name: null, void_reason: null },
  { id: 'gr2', number: 'ENT-2026-0002', supplier: 'Astera (garantia)', invoice_number: null, invoice_key: null, received_on: dateAgo(5), notes: 'Peça de garantia OS-2026-0009', total_cost: 0, created_by_name: 'ana@mci.example', created_at: ago(5), voided_at: null, voided_by_name: null, void_reason: null },
];
export const goods_receipt_items = [
  rcItem('gri1', 'gr1', 'p3', 10, 42), rcItem('gri2', 'gr1', 'p5', 20, 31), rcItem('gri3', 'gr1', 'p9', 2, 340),
  rcItem('gri4', 'gr2', 'p3', 2, 0),
];

// ---------- Logística: coletas pedidas pelos clientes ----------
const pickup = (id: string, code: string, owner: string, name: string, model: string, serial: string, problem: string, status: string, createdAgo: number, extra: Record<string, unknown> = {}) => ({
  id, code, owner_id: owner, registration_id: null, brand: 'Aputure', model, serial_number: serial, problem,
  contact_name: name, contact_phone: '(11) 99999-0000', zip_code: '01310100', street: 'Av. Paulista', number: '1000', complement: 'Sala 12',
  neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP', packages: 1, preferred_date: null, notes: null, status,
  scheduled_for: null, carrier: null, tracking_code: null, tracking_url: null, order_id: null, cancel_reason: null, staff_notes: null,
  created_at: ago(createdAgo), updated_at: ago(createdAgo), ...extra,
});
export const pickup_requests = [
  pickup('pk1', 'COL-2026-0001', 'demo-cli', 'Marina Albuquerque', 'LS 600d Pro', 'AP600D-2201', 'Liga e desliga sozinha depois de alguns minutos.', 'collected', 4,
    { registration_id: 'r1', carrier: 'Correios', tracking_code: 'AA987654321BR', scheduled_for: dateAgo(2) }),
  pickup('pk2', 'COL-2026-0002', 'demo-cli', 'Marina Albuquerque', '200x S', 'AM200XS-7788', 'Ventoinha com ruído alto.', 'requested', 0,
    { registration_id: 'r2', preferred_date: dateAgo(-3) }),
  pickup('pk3', 'COL-2026-0003', 'demo-other', 'Roberto Lima', 'LS 300x', 'SN48654', 'Display apagado.', 'scheduled', 1,
    { registration_id: 'r6', carrier: 'Loggi', scheduled_for: dateAgo(-1), city: 'Rio de Janeiro', state: 'RJ', zip_code: '20040020' }),
  pickup('pk4', 'COL-2026-0004', 'demo-cli', 'Marina Albuquerque', 'Titan Tube', 'ASTT-5521', 'Pixels apagados.', 'received', 12,
    { carrier: 'Correios', tracking_code: 'AA111222333BR', order_id: 'OS-2026-0005', scheduled_for: dateAgo(9) }),
];
export const pickup_events = [
  { id: 'pe1', pickup_id: 'pk1', status: 'requested', summary: 'Coleta solicitada', actor_name: 'Marina Albuquerque', created_at: ago(4) },
  { id: 'pe2', pickup_id: 'pk1', status: 'scheduled', summary: 'Coleta agendada', actor_name: 'ana@mci.example', created_at: ago(3) },
  { id: 'pe3', pickup_id: 'pk1', status: 'collected', summary: 'Equipamento coletado · Correios · rastreio AA987654321BR', actor_name: 'ana@mci.example', created_at: ago(2) },
  { id: 'pe4', pickup_id: 'pk2', status: 'requested', summary: 'Coleta solicitada', actor_name: 'Marina Albuquerque', created_at: ago(0) },
  { id: 'pe5', pickup_id: 'pk3', status: 'requested', summary: 'Coleta solicitada', actor_name: 'Roberto Lima', created_at: ago(1.2) },
  { id: 'pe6', pickup_id: 'pk3', status: 'scheduled', summary: 'Coleta agendada', actor_name: 'ana@mci.example', created_at: ago(1) },
  { id: 'pe7', pickup_id: 'pk4', status: 'requested', summary: 'Coleta solicitada', actor_name: 'Marina Albuquerque', created_at: ago(12) },
  { id: 'pe8', pickup_id: 'pk4', status: 'collected', summary: 'Equipamento coletado · Correios', actor_name: 'ana@mci.example', created_at: ago(9) },
  { id: 'pe9', pickup_id: 'pk4', status: 'received', summary: 'Equipamento recebido na MCI · OS OS-2026-0005', actor_name: 'carlos@mci.example', created_at: ago(7) },
];

// ---------- Faturamento: notas já enviadas ----------
export const billing_submissions = [
  // orçamento já enviado: o faturamento de mentira (vite.config) o devolve para correção na consulta
  { id: 'bs2', order_id: 'OS-2026-0004', tipo: 'orcamento', external_id: 'OS-2026-0004-ORC', numero: null, amount: 1110, duplicate: false, revisions: 1, note: null, sent_by_name: 'ana@mci.example', sent_at: ago(0.5), nf_at: null, returned_at: null, return_reason: null },
  { id: 'bs1', order_id: 'OS-2026-0009', tipo: 'nfse_servico', external_id: 'OS-2026-0009-NFSE-345', numero: '345', amount: 0, duplicate: false, note: null, sent_by_name: 'ana@mci.example', sent_at: ago(1) },
];
