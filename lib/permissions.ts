import type { Role, User } from '../types';

/** Perfis da EQUIPE (o perfil "cliente" é de quem criou conta no site e não aparece na gestão da equipe). */
export const ROLES: Role[] = ['admin', 'tecnico', 'atendente', 'almoxarife'];

export const isStaffRole = (role: Role | undefined | null): boolean => !!role && role !== 'cliente';

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrador',
  tecnico: 'Técnico',
  atendente: 'Atendente',
  almoxarife: 'Almoxarife',
  cliente: 'Cliente',
};

export const ROLE_HINT: Record<Role, string> = {
  admin: 'Acesso total, inclusive equipe, relatórios e exclusões.',
  tecnico: 'Trabalha na bancada: etapas, fotos, cronômetro e estoque.',
  atendente: 'Balcão: OS, orçamentos, clientes e vendas; acompanha a bancada sem alterá-la.',
  almoxarife: 'Responsável pelo estoque: vê só o estoque (peças, contagem, recebimento e fotos). Não acessa OS, clientes nem valores de venda.',
  cliente: 'Conta de cliente: só cadastra e acompanha os próprios produtos.',
};

/**
 * Matriz de permissões. `enforced` indica que o BANCO também barra a ação
 * (migration_phase5_team.sql); as demais só mudam o que aparece na tela.
 */
export const PERMISSIONS = {
  'shop.access': { label: 'Operação: OS, bancada, orçamentos, clientes, garantias, compras e nuvem', roles: ['admin', 'tecnico', 'atendente'], enforced: true },
  'stock.view': { label: 'Ver e editar o estoque (peças, saldos, extrato)', roles: ['admin', 'tecnico', 'atendente', 'almoxarife'], enforced: true },
  'orders.manage': { label: 'Criar e editar OS, orçamentos, clientes e vendas', roles: ['admin', 'tecnico', 'atendente'], enforced: false },
  'bench.work': { label: 'Bancada: marcar etapas, fotos e cronômetro', roles: ['admin', 'tecnico'], enforced: true },
  'inventory.adjust': { label: 'Contagem de inventário e ajuste de saldo (com motivo)', roles: ['admin', 'tecnico', 'almoxarife'], enforced: true },
  'inventory.photo': { label: 'Fotos do produto no estoque e inventário no celular', roles: ['admin', 'tecnico', 'atendente', 'almoxarife'], enforced: true },
  'stock.receive': { label: 'Registrar recebimento de mercadoria (entrada por nota)', roles: ['admin', 'tecnico', 'atendente', 'almoxarife'], enforced: true },
  'logistics.manage': { label: 'Logística: tratar coletas dos clientes e registrar envios com rastreio', roles: ['admin', 'tecnico', 'atendente'], enforced: true },
  'billing.send': { label: 'Enviar a OS pronta (NF-e de peças / NFS-e) para o faturamento', roles: ['admin', 'tecnico', 'atendente'], enforced: true },
  'signature.collect': { label: 'Coletar a assinatura do cliente na tela (entrada e entrega)', roles: ['admin', 'tecnico', 'atendente'], enforced: true },
  'sla.edit': { label: 'Ajustar os prazos (SLA) por situação da OS', roles: ['admin'], enforced: true },
  'signature.remove': { label: 'Remover uma assinatura coletada por engano (antes da entrega)', roles: ['admin'], enforced: true },
  'messages.edit': { label: 'Editar os textos das mensagens ao cliente (Avisos)', roles: ['admin'], enforced: true },
  'orders.reopen': { label: 'Reabrir uma OS entregue (somente leitura), com motivo', roles: ['admin'], enforced: true },
  'warranty.review': { label: 'Aprovar ou recusar cadastros de garantia', roles: ['admin', 'atendente'], enforced: true },
  'delete': { label: 'Excluir OS, vendas e peças', roles: ['admin'], enforced: true },
  'reports.view': { label: 'Ver relatórios', roles: ['admin', 'atendente'], enforced: false },
  'cloud.delete': { label: 'Excluir arquivos da Nuvem', roles: ['admin'], enforced: false },
  'maintenance': { label: 'Manutenção do banco de dados', roles: ['admin'], enforced: false },
  'team.manage': { label: 'Gerenciar equipe e perfis', roles: ['admin'], enforced: true },
} as const satisfies Record<string, { label: string; roles: readonly Role[]; enforced: boolean }>;

export type Permission = keyof typeof PERMISSIONS;

export const roleCan = (role: Role | undefined | null, permission: Permission): boolean =>
  !!role && (PERMISSIONS[permission].roles as readonly Role[]).includes(role);

export const can = (user: Pick<User, 'role'> | null | undefined, permission: Permission): boolean =>
  roleCan(user?.role, permission);
