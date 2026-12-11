import { defineConfig, devices } from '@playwright/test';

/**
 * Testes ponta a ponta: um navegador de verdade usando o sistema em MODO DEMO (dados fictícios em memória,
 * nada de Supabase nem de internet). Cada teste começa do zero: recarregar a página reinicia os dados.
 *   npm run e2e          roda tudo (sobe o demo sozinho na porta 3200, ou reaproveita um que já esteja aberto)
 *   npm run e2e -- --ui  modo interativo
 */
const PORT = 3200;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }, testIgnore: '**/celular.e2e.ts' },
    { name: 'celular', use: { ...devices['Pixel 7'] }, testMatch: '**/celular.e2e.ts' },
  ],
  webServer: {
    command: 'npm run dev:demo',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { VITE_SUPABASE_URL: 'https://exemplo.supabase.co', VITE_SUPABASE_ANON_KEY: 'chave-de-exemplo' },
  },
});
