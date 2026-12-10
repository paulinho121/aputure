/** Traduz as mensagens de erro do Supabase Auth para algo que a pessoa entende. */
export const friendlyAuthError = (msg: string | undefined): string => {
  const m = msg ?? '';
  if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
  if (/already registered|already been registered/i.test(m)) return 'Já existe uma conta com este e-mail. Use "Já tenho conta" para entrar.';
  if (/password/i.test(m) && /(least|short|weak)/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  return m || 'Não foi possível concluir. Tente novamente.';
};
