import { supabase } from './supabase';

const PAYMENT_PROOFS_BUCKET = 'payment-proofs';
const MAX_PROOF_BYTES = 10 * 1024 * 1024; // 10 MB (mesmo limite do bucket)
const ALLOWED_PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/**
 * Comprovantes enviados antes da correção foram gravados como links `blob:`
 * temporários do navegador — deixam de abrir ao recarregar a página e o
 * arquivo nunca chegou a ser guardado. Não há como recuperá-los.
 */
export const isLegacyBlobProof = (value?: string | null): boolean =>
  !!value && value.startsWith('blob:');

/** Envia o comprovante ao bucket privado e devolve o caminho a gravar na OS. */
export async function uploadPaymentProof(orderId: string, file: File): Promise<string> {
  if (!ALLOWED_PROOF_TYPES.includes(file.type)) {
    throw new Error('Formato não suportado. Envie uma imagem (JPG, PNG, WebP) ou um PDF.');
  }
  if (file.size > MAX_PROOF_BYTES) {
    throw new Error('Arquivo maior que 10 MB. Reduza o tamanho e tente de novo.');
  }

  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${orderId}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from(PAYMENT_PROOFS_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;

  return path;
}

/** Abre o comprovante numa nova aba usando um link assinado de curta duração. */
export async function openPaymentProof(path: string): Promise<void> {
  // A aba é aberta já (dentro do clique) para o navegador não bloquear o popup;
  // o endereço é preenchido depois que o link assinado fica pronto.
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;

  const { data, error } = await supabase.storage
    .from(PAYMENT_PROOFS_BUCKET)
    .createSignedUrl(path, 120);

  if (error || !data?.signedUrl) {
    tab?.close();
    throw new Error(error?.message || 'Não foi possível abrir o comprovante.');
  }
  if (tab) tab.location.href = data.signedUrl;
  else window.location.assign(data.signedUrl);
}

/** Remove um comprovante substituído (best-effort: falha não bloqueia nada). */
export async function removePaymentProof(path: string): Promise<void> {
  await supabase.storage.from(PAYMENT_PROOFS_BUCKET).remove([path]);
}
