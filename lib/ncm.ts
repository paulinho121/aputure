/** NCM (Nomenclatura Comum do Mercosul): 8 dígitos, exibido como 0000.00.00. */

/** Só os dígitos (aceita "8539.50.00", "8539 5000"…). */
export const normalizeNcm = (v: string | null | undefined): string => String(v ?? '').replace(/\D/g, '').slice(0, 8);

export const isValidNcm = (v: string | null | undefined): boolean => /^\d{8}$/.test(normalizeNcm(v)) && normalizeNcm(v) === String(v ?? '').replace(/\D/g, '');

/** 85395000 → 8539.50.00 (incompleto: mostra o que tem). */
export const formatNcm = (v: string | null | undefined): string => {
  const d = normalizeNcm(v);
  return [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8)].filter(Boolean).join('.');
};

/** Mensagem de erro para o campo (vazio é permitido: o NCM é opcional no cadastro). */
export const ncmError = (v: string | null | undefined): string | null => {
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  return isValidNcm(raw) ? null : 'O NCM tem 8 dígitos (ex.: 8539.50.00)';
};
