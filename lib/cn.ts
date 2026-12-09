/** Junta nomes de classe ignorando valores vazios. */
export const cn = (...parts: Array<string | false | null | undefined>) =>
  parts.filter(Boolean).join(' ');
