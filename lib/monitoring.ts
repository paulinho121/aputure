/**
 * Monitoramento de erros (Sentry). Desligado sem VITE_SENTRY_DSN, no modo demo e em desenvolvimento.
 * O SDK só é baixado quando está ligado (import dinâmico): quem não usa não paga nada no pacote.
 *
 * Privacidade (LGPD): nada de dados pessoais sai daqui. Sem replay, sem corpo de requisições, sem e-mail.
 * Endereços são reduzidos à tela (os links de acompanhamento, convite e recuperação carregam chaves secretas
 * no endereço), e e-mails/chaves que apareçam em mensagens de erro são trocados por [email]/[segredo].
 */
type SentryModule = typeof import('@sentry/react');
let sentry: SentryModule | null = null;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const SECRET = /\b(?:eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{32,})\b/g;

/** Tira e-mails, JWTs, UUIDs e sequências longas (chaves) de um texto. */
export const scrubText = (s: string): string => s.replace(EMAIL, '[email]').replace(SECRET, '[segredo]');

/** Mantém só o endereço da tela: sem consulta (?...) e sem o que vem depois do primeiro trecho da rota (#/tela/<id>). */
export const scrubUrl = (raw: string): string => {
  try {
    const u = new URL(raw);
    let hash = '';
    if (u.hash.startsWith('#/')) {
      const [route] = u.hash.slice(2).split('?');
      const parts = route.split('/').filter(Boolean);
      hash = `#/${parts[0] ?? ''}${parts.length > 1 ? '/:id' : ''}`;
    } else if (u.hash) {
      hash = '#[removido]'; // ex.: #access_token=... (login/recuperação de senha)
    }
    return `${u.origin}${u.pathname}${hash}`;
  } catch {
    return '[endereço removido]';
  }
};

const scrubValue = (v: unknown): unknown => {
  if (typeof v === 'string') return /^https?:\/\//.test(v) ? scrubUrl(v) : scrubText(v);
  return v;
};

/** Limpa um evento do Sentry antes de enviar. Exportada para teste. */
export const scrubEvent = <T extends Record<string, any>>(event: T): T => {
  const e: any = event;
  if (e.request) {
    if (e.request.url) e.request.url = scrubUrl(e.request.url);
    delete e.request.query_string; delete e.request.cookies; delete e.request.data; delete e.request.headers;
  }
  if (e.user) e.user = e.user.id ? { id: e.user.id } : undefined; // só o id interno, nunca e-mail/IP
  if (e.message) e.message = scrubText(e.message);
  for (const ex of e.exception?.values ?? []) if (ex.value) ex.value = scrubText(ex.value);
  for (const b of e.breadcrumbs ?? []) {
    if (b.message) b.message = scrubText(b.message);
    if (b.data) for (const k of Object.keys(b.data)) b.data[k] = scrubValue(b.data[k]);
  }
  return event;
};

export const monitoringEnabled = (env: { DEV?: boolean; MODE?: string; VITE_SENTRY_DSN?: string } = import.meta.env): boolean =>
  !!env.VITE_SENTRY_DSN && !env.DEV && env.MODE !== 'demo';

export async function initMonitoring(): Promise<void> {
  if (sentry || !monitoringEnabled()) return;
  try {
    const mod = await import('@sentry/react');
    mod.init({
      dsn: import.meta.env.VITE_SENTRY_DSN,
      environment: import.meta.env.MODE,
      release: typeof __APP_RELEASE__ === 'undefined' ? 'local' : __APP_RELEASE__,
      // Coleta mínima: nada de dados do usuário, cookies, cabeçalhos, corpos de requisição ou parâmetros de endereço.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0,
      ignoreErrors: ['ResizeObserver loop limit exceeded', 'ResizeObserver loop completed with undelivered notifications.'],
      beforeSend: (event) => scrubEvent(event),
      beforeBreadcrumb: (b) => scrubEvent({ breadcrumbs: [b] }).breadcrumbs![0],
    });
    sentry = mod;
  } catch { /* o monitoramento nunca derruba o sistema */ }
}

/** Registra um erro que o app tratou (ou o que a tela de erro mostrou). Sem efeito se desligado. */
export function captureError(error: unknown, context?: Record<string, unknown>): void {
  try { sentry?.captureException(error, context ? { extra: context } : undefined); } catch { /* idem */ }
}

/** Associa os próximos erros ao usuário interno (só id e perfil, para saber "quem foi afetado"). */
export function setMonitoringUser(user: { id: string; role?: string } | null): void {
  try {
    if (!sentry) return;
    sentry.setUser(user ? { id: user.id } : null);
    sentry.setTag('role', user?.role ?? 'none');
  } catch { /* idem */ }
}
