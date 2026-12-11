/** Para onde voltar depois do login: só caminhos internos do app (nada de endereço externo) e nunca a própria tela de login. */
export const safeReturnPath = (from: unknown): string =>
  typeof from === 'string' && /^\/(?!\/)/.test(from) && !from.startsWith('/login') ? from : '/';
