import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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

export default defineConfig(({ mode }) => ({
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
  plugins: [demoSupabase(mode), react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    }
  }
}));
