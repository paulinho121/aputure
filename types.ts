export enum OrderStatus {
  PENDING = 'Recebido',
  DIAGNOSING = 'Em Análise',
  WAITING_APPROVAL = 'Aguardando Aprovação',
  WAITING_PARTS = 'Aguardando Peça',
  /** Aprovado e na fila de manutenção: a ordem da fila é a ordem de aprovação. */
  WAITING_MAINTENANCE = 'Aguardando Manutenção',
  IN_REPAIR = 'Em Reparo',
  COMPLETED = 'Pronto',
  RETURN = 'Devolução',
  DELIVERED = 'Entregue'
}

export interface Brand {
  id: string;
  name: string;
  logoUrl?: string;
}

export interface Part {
  id: string;
  name: string;
  /** SKU interno (código da casa): único no estoque. */
  code: string;
  /** SKU do fabricante (o código que a Aputure/Astera/etc. usa). */
  skuManufacturer?: string;
  /** NCM, só os 8 dígitos. */
  ncm?: string;
  /** Custo médio (R$), calculado nos recebimentos. */
  cost?: number;
  brandId?: string; // Link to Brand table
  category: string;
  quantity: number;
  minStock: number;
  price: number;
  location: string;
  imageUrl?: string;
  manufacturer?: 'Aputure' | 'Astera' | 'Cream Source' | string;
  unitsPerPackage?: number;
}

export interface Client {
  id: string;
  name: string;
  document: string; // CPF or CNPJ
  email: string;
  phone: string;
  address: string;
  zipCode?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  notes?: string;
}

export interface PurchaseOrder {
  id: string;
  clientId: string;
  entryDate: string;
  status: string;
  items: ServiceOrderItem[];
  totalAmount: number;
  paymentMethod?: string;
  paymentProofUrl?: string;
  invoiceNumber?: string;
  stockDeducted: boolean;
  discountPercentage?: number;
  shippingCost?: number;
  shippingType?: string;
}

export interface ServiceOrderItem {
  partId: string;
  quantity: number;
  unitPrice: number;
  /** Quanto já foi confirmado na bancada (e baixado do estoque). Só nas OS. */
  consumedQty?: number;
}

export interface ServiceOrder {
  id: string;
  /** Quando o orçamento foi aprovado (o banco carimba sozinho); define a ordem da fila de manutenção. */
  approvedAt?: string;
  clientId: string;
  model: string;
  serialNumber: string;
  condition: string;
  faultDescription: string;
  accessories: string[];
  entryDate: string;
  status: OrderStatus;
  serviceType: 'Paid' | 'Warranty';
  items: ServiceOrderItem[]; // Used for quotes
  laborCost: number;
  laborDescription?: string; // Description of labor/service to be performed
  shippingMethod?: string;
  shippingCost?: number;
  discount?: number;
  photos: string[];
  paymentMethod?: string;
  paymentProofUrl?: string;
  invoiceNumber?: string;
  technicalReport?: string;
  stockDeducted?: boolean;
  trackingToken?: string;
  // Envio ao cliente (rastreável)
  shippingCarrier?: string;
  shippingCode?: string;
  shippingUrl?: string;
  shippedAt?: string;
  deliveryEta?: string;
}

/** Nota enviada da OS para o faturamento (registro do envio). */
export interface BillingSubmission {
  id: string;
  orderId: string;
  tipo: 'nfe_pecas' | 'nfse_servico' | 'orcamento';
  externalId: string;
  numero?: string;
  amount?: number;
  /** O faturamento já tinha recebido esta nota (resposta "duplicado"). */
  duplicate: boolean;
  /** Orçamento: quantas vezes foi enviado (reenviar substitui o anterior no faturamento). */
  revisions?: number;
  /** Orçamento: NF emitida pelo faturamento (XML arquivado aqui). */
  nfNumero?: string;
  nfAt?: string;
  /** Orçamento: o faturista devolveu para correção (limpa ao reenviar). */
  returnedAt?: string;
  returnReason?: string;
  sentByName?: string;
  sentAt: string;
}

/** Coleta pedida pelo cliente: equipamento do cliente → MCI. */
export type PickupStatus = 'requested' | 'scheduled' | 'collected' | 'received' | 'cancelled';

export interface PickupRequest {
  id: string;
  code: string;
  ownerId: string;
  registrationId?: string;
  brand?: string;
  model: string;
  serialNumber?: string;
  problem: string;
  contactName: string;
  contactPhone: string;
  zipCode: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  packages: number;
  preferredDate?: string;
  notes?: string;
  status: PickupStatus;
  scheduledFor?: string;
  carrier?: string;
  trackingCode?: string;
  trackingUrl?: string;
  orderId?: string;
  cancelReason?: string;
  staffNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PickupEvent {
  id: string;
  pickupId: string;
  status: PickupStatus;
  summary: string;
  actorName?: string;
  createdAt: string;
}

export interface Settings {
  id: string;
  techName: string;
  techEmail: string;
  techPhone: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  is_master?: boolean;
}

/** Perfis de acesso (ver lib/permissions.ts). */
export type Role = 'admin' | 'tecnico' | 'atendente' | 'almoxarife' | 'cliente';

export interface TeamMember {
  id: string;
  email: string;
  name?: string;
  role: Role;
}

export type RegistrationStatus = 'pending' | 'approved' | 'rejected';

/** Produto cadastrado pelo cliente com a nota fiscal, para valer a garantia. */
export interface ProductRegistration {
  id: string;
  ownerId: string;
  brand: string;
  model: string;
  serialNumber: string;
  purchaseDate: string; // AAAA-MM-DD
  store?: string;
  invoiceNumber?: string;
  invoiceKey?: string;
  invoicePath: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerDocument?: string;
  status: RegistrationStatus;
  rejectReason?: string;
  warrantyMonths?: number;
  warrantyEnd?: string; // AAAA-MM-DD
  reviewedByName?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface WarrantyBrand {
  id: string;
  name: string;
  logoUrl?: string;
  months: number;
}

/** Intervalo de trabalho cronometrado de um técnico numa OS. */
export interface WorkSession {
  id: string;
  orderId: string;
  userId: string;
  userName: string;
  startedAt: string;
  endedAt?: string;
}

/** Tipo da foto: do reparo (bancada), da entrada ou da saída (entrega) do produto. */
export type PhotoKind = 'repair' | 'entry' | 'exit';

/** Foto da OS; `thumb` é a miniatura (data URL), `path` o arquivo original no bucket privado. */
export interface RepairPhoto {
  id: string;
  kind: PhotoKind;
  orderId: string;
  stepId?: string;
  path: string;
  thumb?: string;
  caption?: string;
  visibleToClient: boolean;
  createdByName?: string;
  createdAt: string;
}
/** Assinatura do cliente colhida na tela: na entrada do equipamento ou no recebimento (entrega). */
export type SignatureKind = 'entry' | 'delivery';
export interface OrderSignature {
  id: string;
  orderId: string;
  kind: SignatureKind;
  signerName: string;
  statement: string;
  /** PNG em data URL. */
  image: string;
  imageHash: string;
  signedByName?: string;
  createdAt: string;
}
// ---------- Fase 4: bancada, histórico e estoque avançado ----------

export const REPAIR_PHASES = ['Diagnóstico', 'Reparo', 'Testes', 'Entrega'] as const;
export type RepairPhase = (typeof REPAIR_PHASES)[number];

export interface RepairStep {
  id: string;
  orderId: string;
  position: number;
  phase: string;
  title: string;
  hint?: string;
  required: boolean;
  visibleToClient: boolean;
  done: boolean;
  doneAt?: string;
  doneByName?: string;
  note?: string; // interna: nunca aparece no rastreio público
}

export interface RepairTemplateStep {
  phase: string;
  title: string;
  hint?: string;
  required?: boolean;
  visible?: boolean;
}

export interface RepairTemplate {
  id: string;
  name: string;
  description?: string;
  steps: RepairTemplateStep[];
}

export type OrderEventKind = 'created' | 'status' | 'edited' | 'items' | 'step' | 'steps' | 'stock' | 'deleted' | 'note' | 'notified' | 'parts';

export interface OrderEvent {
  id: string;
  orderType: 'service' | 'purchase';
  orderId: string;
  kind: OrderEventKind | string;
  summary: string;
  /** Dados estruturados do evento (ex.: { from, to } nas mudanças de status). */
  data?: Record<string, any>;
  actorName?: string;
  createdAt: string;
}

export type StockReason = 'initial' | 'manual' | 'service_order' | 'purchase_order' | 'return' | 'count';

export interface StockMovement {
  id: string;
  partId: string;
  delta: number;
  balanceAfter: number;
  reason: StockReason | string;
  refId?: string;
  note?: string;
  actorName?: string;
  createdAt: string;
}

// ---------- Fase 7: pedidos de peças de garantia ----------
export type PartRequestStatus = 'requested' | 'approved' | 'shipped' | 'received' | 'cancelled';

export interface PartRequestItem {
  code?: string;
  name: string;
  qty: number;
}

/** Pedido de peças à Aputure para uma OS em garantia. */
export interface PartRequest {
  id: string;
  orderId: string;
  portalRef?: string; // nº do pedido/ticket no portal da Aputure
  status: PartRequestStatus;
  items: PartRequestItem[];
  trackingCode?: string;
  carrier?: string;
  eta?: string; // AAAA-MM-DD
  notes?: string;
  requestedAt: string;
  approvedAt?: string;
  shippedAt?: string;
  receivedAt?: string;
  createdByName?: string;
}

/** Recebimento de mercadoria (entrada de estoque por nota fiscal). */
export interface GoodsReceiptItem {
  id: string;
  partId?: string;
  partName: string;
  partCode?: string;
  qty: number;
  unitCost?: number;
}

export interface GoodsReceipt {
  id: string;
  number: string;
  supplier?: string;
  invoiceNumber?: string;
  invoiceKey?: string;
  receivedOn: string;
  notes?: string;
  totalCost: number;
  createdByName?: string;
  createdAt: string;
  voidedAt?: string;
  voidedByName?: string;
  voidReason?: string;
  items: GoodsReceiptItem[];
}
