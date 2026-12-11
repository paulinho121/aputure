/**
 * Assinatura do cliente colhida na tela (entrada e entrega). O banco guarda a imagem, o nome, a declaração mostrada,
 * quem coletou, quando e um hash; ninguém altera depois (só o administrador remove, antes da entrega, com motivo).
 * Não é assinatura digital certificada (ICP-Brasil): é o aceite do cliente, com data, hora e responsável.
 */
import { supabase } from './supabase';
import type { OrderSignature, SignatureKind } from '../types';

export const SIGNATURE_LABEL: Record<SignatureKind, string> = { entry: 'Entrada do equipamento', delivery: 'Recebimento na entrega' };

/** Declaração que o cliente lê antes de assinar; o texto fica gravado junto da assinatura. */
export const SIGNATURE_STATEMENT: Record<SignatureKind, string> = {
  entry:
    'Declaro que entreguei à MCI Assistência Técnica o equipamento descrito nesta OS, com os acessórios e nas condições registrados, '
    + 'e estou ciente de que ele será analisado e o orçamento enviado para minha aprovação.',
  delivery:
    'Declaro que recebi da MCI Assistência Técnica o equipamento descrito nesta OS, com os acessórios registrados, após o serviço realizado.',
};

export const signatureFromRow = (r: any): OrderSignature => ({
  id: r.id, orderId: r.order_id, kind: r.kind as SignatureKind, signerName: r.signer_name, statement: r.statement,
  image: r.image, imageHash: r.image_hash, signedByName: r.signed_by_name ?? undefined, createdAt: r.created_at,
});

export const fetchSignatures = async (orderId: string): Promise<OrderSignature[]> => {
  const { data, error } = await supabase.from('order_signatures').select('*').eq('order_id', orderId).order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map(signatureFromRow);
};

export const signOrder = async (orderId: string, kind: SignatureKind, signerName: string, image: string) => {
  const name = signerName.trim();
  if (name.length < 2) throw new Error('Informe o nome de quem assina.');
  const { error } = await supabase.rpc('sign_order', {
    p_order_id: orderId, p_kind: kind, p_signer_name: name, p_image: image, p_statement: SIGNATURE_STATEMENT[kind],
  });
  if (error) throw new Error(error.message);
};

export const removeSignature = async (orderId: string, kind: SignatureKind, reason: string) => {
  if (reason.trim().length < 5) throw new Error('Explique o motivo (mínimo 5 letras).');
  const { error } = await supabase.rpc('remove_order_signature', { p_order_id: orderId, p_kind: kind, p_reason: reason.trim() });
  if (error) throw new Error(error.message);
};

/** Mesma checagem do banco, para avisar antes de enviar. */
export const isValidSignatureImage = (img: string) =>
  /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(img) && img.length >= 400 && img.length <= 80000;
