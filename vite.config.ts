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
    const asked = new Map<string, number>();
    server.middlewares.use('/api/faturamento', (req, res) => {
      void handleBilling(req, res, {
        config: { url: 'https://faturamento.demo/api/assistencia-nota', secret: 'demo' },
        authorize: async () => ({ role: 'admin' }),
        orderStatus: async () => ({ status: 'Pronto', approved: true }),
        forward: async (method, _url, _secret, body: any) => {
          if (method === 'GET' && _url.includes('id_externo=')) {
            const id = new URL(_url).searchParams.get('id_externo')!;
            // Demo: o faturista devolveu este orçamento (até ser reenviado) para correção.
            if (id === 'OS-2026-0004-ORC' && !seen.has(id)) return { status: 200, json: { ok: true, id_externo: id, status: 'devolvido', motivo: 'Faltou o CNPJ do cliente e o valor do frete está divergente.' } };
            if (!seen.has(id)) return { status: 404, json: { error: 'Orçamento não encontrado.' } };
            // Demo: a 1ª consulta ainda não tem XML; a 2ª já tem (faturista emitiu a NF).
            const n = (asked.get(id) ?? 0) + 1; asked.set(id, n);
            if (n < 2) return { status: 404, json: { ok: false, anexado: false, error: 'Ainda não há XML anexado.' } };
            const xml = '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe><ide><nNF>1234</nNF></ide></infNFe></NFe></nfeProc>';
            return { status: 200, json: { ok: true, id_externo: id, status: 'faturado', nf_numero: '1234', xml_nome: 'nfe-1234.xml', xml_base64: Buffer.from(xml).toString('base64') } };
          }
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
  // Versão publicada (para o monitoramento dizer em qual publicação o erro apareceu).
  define: { __APP_RELEASE__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 7)) },
  plugins: [demoSupabase(mode), demoBilling(mode), react()],
  build: {
    rollupOptions: {
      output: {
        // Bibliotecas que quase nunca mudam ficam em arquivos próprios: o navegador as guarda entre publicações.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'vendor-react';
          if (id.includes('@supabase')) return 'vendor-supabase';
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    }
  }
}));
