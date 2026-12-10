/**
 * Convite de acesso da equipe. Parte pura (link, mensagem do WhatsApp, rótulos) no topo;
 * acesso ao banco abaixo. A regra de verdade mora no banco (migration_phase11_invites.sql):
 * o código só aparece uma vez, o link vale uma vez e expira.
 */
import { supabase } from './supabase';
import { ROLE_LABEL } from './permissions';
import type { Role } from '../types';

export type InviteRole = Exclude<Role, 'cliente'>;
export type InviteState = 'pending' | 'used' | 'revoked' | 'expired';
export type InviteReason = 'not_found' | 'used' | 'revoked' | 'expired';

export const DEFAULT_INVITE_DAYS = 7;
export const INVITE_DAY_OPTIONS = [1, 3, 7, 14, 30] as const;

export interface CreatedInvite {
  id: string;
  token: string;
  role: InviteRole;
  email?: string;
  name?: string;
  expiresAt: string;
}

export interface InviteRow {
  id: string;
  role: InviteRole;
  email?: string;
  name?: string;
  state: InviteState;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
  usedBy?: string;
}

export type InviteInfo =
  | { valid: true; role: InviteRole; email?: string; name?: string; expiresAt: string }
  | { valid: false; reason: InviteReason };

// ---------- Parte pura ----------
/** Endereço que a pessoa abre. O app usa rota por "#", então o código vai depois dele. */
export const inviteUrl = (token: string, origin: string = window.location.origin): string =>
  `${origin.replace(/\/+$/, '')}/#/convite/${encodeURIComponent(token)}`;

/** Texto pronto para colar no WhatsApp. */
export const inviteMessage = (invite: Pick<CreatedInvite, 'token' | 'role' | 'name' | 'expiresAt'>, origin?: string): string => {
  const hello = invite.name ? `Olá, ${invite.name.split(' ')[0]}!` : 'Olá!';
  const until = new Date(invite.expiresAt).toLocaleDateString('pt-BR');
  return [
    `${hello} Você foi convidado(a) para a equipe da MCI Assistência Técnica como ${ROLE_LABEL[invite.role]}.`,
    '',
    'Para criar o seu acesso, abra o link abaixo (vale uma vez, até ' + until + '):',
    inviteUrl(invite.token, origin),
  ].join('\n');
};

export const whatsappLink = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`;

export const STATE_LABEL: Record<InviteState, string> = {
  pending: 'Aguardando',
  used: 'Aceito',
  revoked: 'Cancelado',
  expired: 'Expirado',
};

export const REASON_MESSAGE: Record<InviteReason, string> = {
  not_found: 'Este link de convite não existe. Confira se ele foi copiado por inteiro.',
  used: 'Este convite já foi utilizado. Se foi você, entre com o seu e-mail e senha.',
  revoked: 'Este convite foi cancelado. Peça um novo ao administrador.',
  expired: 'Este convite expirou. Peça um novo ao administrador.',
};

/** Dias que faltam (arredondado para cima); 0 se já passou. */
export const daysLeft = (expiresAt: string, now: number = Date.now()): number =>
  Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000));

/** Extrai o código de um link inteiro ou do código puro (quem cola o endereço no campo). */
export const tokenFromInput = (input: string): string => {
  const s = input.trim();
  const m = s.match(/\/convite\/([A-Za-z0-9]+)/);
  return m ? m[1] : s.replace(/[^A-Za-z0-9]/g, '');
};

const infoFromJson = (j: any): InviteInfo =>
  j?.valid
    ? { valid: true, role: j.role, email: j.email ?? undefined, name: j.name ?? undefined, expiresAt: j.expires_at }
    : { valid: false, reason: (['used', 'revoked', 'expired'] as const).includes(j?.reason) ? j.reason : 'not_found' };

export const rowFromJson = (r: any): InviteRow => ({
  id: r.id,
  role: r.role,
  email: r.email ?? undefined,
  name: r.name ?? undefined,
  state: r.state,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  usedAt: r.used_at ?? undefined,
  usedBy: r.used_by || undefined,
});

// ---------- Banco ----------
const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
};

export const createInvite = async (
  role: InviteRole, opts: { email?: string; name?: string; days?: number } = {},
): Promise<CreatedInvite> => {
  const j: any = must(await supabase.rpc('create_staff_invite', {
    p_role: role,
    p_email: opts.email?.trim() || null,
    p_name: opts.name?.trim() || null,
    p_days: opts.days ?? DEFAULT_INVITE_DAYS,
  }));
  return { id: j.id, token: j.token, role: j.role, email: j.email ?? undefined, name: j.name ?? undefined, expiresAt: j.expires_at };
};

export const listInvites = async (): Promise<InviteRow[]> => {
  const j: any = must(await supabase.rpc('list_staff_invites'));
  return (Array.isArray(j) ? j : []).map(rowFromJson);
};

export const revokeInvite = async (id: string): Promise<void> => {
  must(await supabase.rpc('revoke_staff_invite', { p_id: id }));
};

/** Público: o que a página do link mostra antes de criar a conta. */
export const fetchInviteInfo = async (token: string): Promise<InviteInfo> =>
  infoFromJson(must(await supabase.rpc('invite_info', { p_token: token })));

/** Quem já tem conta e está logado aceita o convite (vira equipe). */
export const acceptInvite = async (token: string): Promise<InviteRole> =>
  must(await supabase.rpc('accept_staff_invite', { p_token: token })) as InviteRole;
