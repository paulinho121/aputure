import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleBilling } from './api/faturamento';

// Modo demo (npm run dev:demo): troca o cliente do Supabase por um falso em memória.
const demoSupabase = (mode: string): Plugin => ({
  name: 'demo-supabase',
  enforce: 'pre',
  resolveId(source, importer) {
    const isClient = /(^|\/)lib\/supabase$/.test(source) || source === './supabase';
    if (mode === 'demo' && importer && isClient && !importer.replace(/\\/g, '/').includes('/demo/')) {
      return path.resolve(__dirname, 'demo/supabase.ts');
    }
    return null;
  },
});

// Modo demo: /api/faturamento funciona com um "faturamento" falso (nada sai da máquina),
// usando a mesma função de produção com dependências de mentira.
const demoBilling = (mode: string): Plugin => ({
  name: 'demo-billing',
  configureServer(server) {
    if (mode !== 'demo') return;
    const seen = new Set<string>();
    server.middlewares.use('/api/faturamento', (req, res) => {
      void handleBilling(req, res, {
        config: { url: 'https://faturamento.demo/api/assistencia-nota', secret: 'demo' },
        authorize: async () => ({ role: 'admin' }),
        orderStatus: async () => ({ status: 'Pronto', approved: true }),
        forward: async (method, _url, _secret, body: any) => {
          if (method === 'GET') return { status: 200, json: { ok: true } };
          if (body.tipo === 'nfe_pecas' && !Buffer.from(body.xml_base64, 'base64').toString('utf8').includes('05502390000383')) {
            return { status: 404, json: { error: 'Emitente não cadastrado: o CNPJ do emissor não é o da filial SP.' } };
          }
          if (body.tipo === 'orcamento') {
            const again = seen.has(body.id_externo);
            seen.add(body.id_externo);
            return again ? { status: 200, json: { ok: true, atualizado: true } } : { status: 201, json: { ok: true } };
          }
          if (seen.has(body.id_externo)) return { status: 409, json: { error: 'Nota já enviada.', duplicado: true } };
          seen.add(body.id_externo);
          return { status: 201, json: { ok: true, tipo: body.tipo, numero: body.numero ?? '1' } };
        },
      });
    });
  },
});

export default defineConfig(({ mode }) => ({
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
  plugins: [demoSupabase(mode), demoBilling(mode), react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    }
  }
}));
