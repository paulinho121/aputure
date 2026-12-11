import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import handler, { cleanUrl, summarize } from '../api/csp-report';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const headers = (): Record<string, string> =>
  Object.fromEntries(JSON.parse(read('vercel.json')).headers[0].headers.map((h: { key: string; value: string }) => [h.key, h.value]));
const directives = (csp: string) => Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v]; }));

describe('cabeçalhos de segurança (vercel.json)', () => {
  it('traz os cabeçalhos básicos', () => {
    const h = headers();
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['X-Frame-Options']).toBe('DENY');
    expect(h['Strict-Transport-Security']).toMatch(/max-age=\d{7,}/);
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['Permissions-Policy']).toContain('camera=(self)');
    expect(h['Permissions-Policy']).toContain('geolocation=()');
  });

  it('já bloqueia o essencial: clickjacking, <object>, <base> e formulários para fora', () => {
    const d = directives(headers()['Content-Security-Policy']);
    expect(d['frame-ancestors']).toEqual(["'none'"]);
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'self'"]);
    expect(d['form-action']).toEqual(["'self'"]);
  });

  it('a política completa (em modo relatório) é restrita e cobre o que o app usa', () => {
    const d = directives(headers()['Content-Security-Policy-Report-Only']);
    expect(d['default-src']).toEqual(["'self'"]);
    expect(d['script-src']).toEqual(["'self'"]); // sem inline, sem eval, sem CDN
    for (const dir of Object.values(d)) expect(dir).not.toContain("'unsafe-eval'");
    expect(d['connect-src']).toEqual(expect.arrayContaining(["'self'", 'https://*.supabase.co', 'wss://*.supabase.co']));
    expect(d['worker-src']).toEqual(expect.arrayContaining(["'self'", 'blob:']));
    expect(d['img-src']).toEqual(expect.arrayContaining(['data:', 'blob:'])); // assinatura (data:) e fotos
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['frame-ancestors']).toEqual(["'none'"]);
    expect(d['report-uri']).toEqual(['/api/csp-report']);
  });
});

describe('o app cumpre a política', () => {
  it('index.html não tem script inline nem atributos de evento', () => {
    const html = read('index.html');
    const inline = [...html.matchAll(/<script\b([^>]*)>/gi)].filter((m) => !/\bsrc=/.test(m[1]));
    expect(inline).toEqual([]);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).toContain('/theme-init.js');
    expect(fs.existsSync(path.join(root, 'public/theme-init.js'))).toBe(true);
  });

  it('nenhum código carrega script, worker ou fonte de CDN de terceiros', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(dir, e.name)); else if (/\.(tsx?|css|html)$/.test(e.name)) files.push(path.join(dir, e.name));
      }
    };
    ['components', 'pages', 'lib', 'context'].forEach(walk);
    files.push('index.html', 'index.tsx', 'App.tsx', 'index.css');
    const offenders = files.filter((f) => /unpkg\.com|cdn\.jsdelivr|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|<script[^>]+src=["']https?:/i.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('eval/new Function não aparecem no código próprio', () => {
    const src = ['lib', 'components', 'pages', 'context'].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(d, f)));
    expect(src.filter((f) => /\beval\s*\(|new Function\s*\(/.test(read(f)))).toEqual([]);
  });
});

describe('endpoint de relatórios da política', () => {
  it('limpa a URL: sem consulta nem fragmento (podem ter o token da OS)', () => {
    expect(cleanUrl('https://mcitech.vercel.app/tracking/OS-1?token=SEGREDO#/x')).toBe('https://mcitech.vercel.app/tracking/OS-1');
    expect(cleanUrl('inline')).toBe('inline');
    expect(cleanUrl(undefined)).toBe('');
    expect(cleanUrl('texto?token=SEGREDO')).toBe('texto');
  });

  it('entende os dois formatos de relatório e não vaza o token', () => {
    const old = { 'csp-report': { 'violated-directive': 'script-src', 'blocked-uri': 'https://evil.example/x.js?t=SEGREDO', 'document-uri': 'https://mcitech.vercel.app/?token=SEGREDO', disposition: 'report' } };
    const modern = [{ type: 'csp-violation', body: { effectiveDirective: 'img-src', blockedURL: 'data', documentURL: 'https://mcitech.vercel.app/orders' } }];
    const a = summarize(old); const b = summarize(modern);
    expect(a).toEqual(['[csp] script-src bloqueou https://evil.example/x.js em https://mcitech.vercel.app/ (report)']);
    expect(b).toEqual(['[csp] img-src bloqueou data em https://mcitech.vercel.app/orders']);
    expect(JSON.stringify([a, b])).not.toContain('SEGREDO');
  });

  it('lixo ou excesso não quebra nem enche o log', () => {
    expect(summarize(undefined)).toEqual([]);
    expect(summarize('texto')).toEqual([]);
    expect(summarize(Array.from({ length: 50 }, () => ({ 'csp-report': { 'violated-directive': 'img-src', 'blocked-uri': 'x' } }))).length).toBe(5);
  });
});

describe('handler /api/csp-report', () => {
  const call = async (method: string, body?: unknown) => {
    const logs: string[] = [];
    const spy = (await import('vitest')).vi.spyOn(console, 'warn').mockImplementation((m: string) => { logs.push(m); });
    const res: any = { statusCode: 0, headers: {} as Record<string, string>, setHeader(k: string, v: string) { this.headers[k] = v; }, end() { this.ended = true; } };
    await handler({ method, body } as any, res);
    spy.mockRestore();
    return { res, logs };
  };
  it('responde 204 e registra a violação', async () => {
    const { res, logs } = await call('POST', { 'csp-report': { 'violated-directive': 'img-src', 'blocked-uri': 'https://x.example/a.png', 'document-uri': 'https://mcitech.vercel.app/' } });
    expect(res.statusCode).toBe(204);
    expect(logs).toEqual(['[csp] img-src bloqueou https://x.example/a.png em https://mcitech.vercel.app/']);
  });
  it('aceita corpo em texto, ignora JSON quebrado e recusa outros métodos', async () => {
    expect((await call('POST', '{"csp-report":{"violated-directive":"script-src","blocked-uri":"inline"}}')).logs).toHaveLength(1);
    expect((await call('POST', '{quebrado')).res.statusCode).toBe(204);
    const g = await call('GET');
    expect(g.res.statusCode).toBe(405); expect(g.res.headers.Allow).toBe('POST');
  });
});
