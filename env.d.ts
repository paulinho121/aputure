/** Identificação da versão publicada (commit da Vercel); "local" fora dela. Definida em vite.config.ts. */
declare const __APP_RELEASE__: string;

interface ImportMetaEnv {
  /** Endereço (DSN) do projeto no Sentry. Sem ele, o monitoramento fica desligado. */
  readonly VITE_SENTRY_DSN?: string;
}
