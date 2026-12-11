/**
 * Recebe os relatórios de violação da política de segurança (CSP) enviados pelo navegador e os escreve no log da Vercel
 * (Deployments > Logs, procure por "[csp]"). Serve para descobrir, antes de ativar o bloqueio, se alguma tela usa algo
 * que a política não permite. Não guarda nada, não responde com dados e corta tudo que pode carregar informação pessoal
 * (parâmetros da URL, trechos de código).
 *
 * Arquivo sem imports locais de propósito (a Vercel o empacota sozinho).
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

const MAX_BODY = 4096;

/** Só origem e caminho: sem ?consulta e sem #fragmento (podem ter o token de acompanhamento da OS). */
export const cleanUrl = (u: unknown): string => {
  if (typeof u !== 'string') return '';
  if (u === 'inline' || u === 'eval' || u === 'data' || u === 'blob' || u === 'self') return u;
  try { const x = new URL(u); return `${x.origin}${x.pathname}`.slice(0, 200); } catch { return u.split(/[?#]/)[0].slice(0, 200); }
};

/** Aceita os dois formatos: report-uri ({"csp-report": {...}}) e Reporting API ([{type:"csp-violation", body:{...}}]). */
export const summarize = (raw: unknown): string[] => {
  const items: any[] = Array.isArray(raw) ? raw : [raw];
  const out: string[] = [];
  for (const it of items.slice(0, 5)) {
    const r = it?.['csp-report'] ?? it?.body ?? it;
    if (!r || typeof r !== 'object') continue;
    const directive = String(r['violated-directive'] ?? r.effectiveDirective ?? r['effective-directive'] ?? '').slice(0, 60);
    const blocked = cleanUrl(r['blocked-uri'] ?? r.blockedURL ?? r.blockedURI);
    const page = cleanUrl(r['document-uri'] ?? r.documentURL ?? r.documentURI);
    const disposition = String(r.disposition ?? '').slice(0, 10);
    if (directive || blocked) out.push(`[csp] ${directive} bloqueou ${blocked || '(?)'} em ${page || '(?)'}${disposition ? ` (${disposition})` : ''}`);
  }
  return out;
};

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('Allow', 'POST'); res.end(); return; }
  try {
    let body: unknown = req.body;
    if (body === undefined) {
      let size = 0; const chunks: Buffer[] = [];
      for await (const c of req) { size += (c as Buffer).length; if (size > MAX_BODY) break; chunks.push(c as Buffer); }
      const text = Buffer.concat(chunks).toString('utf8').slice(0, MAX_BODY);
      body = text ? JSON.parse(text) : undefined;
    } else if (typeof body === 'string') {
      body = JSON.parse(body.slice(0, MAX_BODY));
    }
    for (const line of summarize(body)) console.warn(line);
  } catch { /* relatório malformado: ignora */ }
  res.statusCode = 204;
  res.end();
}
