import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, KeyRound, MonitorPlay, Power } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, confirmAction, toast } from '../ui';
import { fetchTvSettings, rotateTvToken, setTvEnabled, tvLink, type TvSettings } from '../../lib/tv';

/** Administração do painel da TV: liga/desliga, copia o link e troca a chave. Só aparece para admin. */
export const TvPanelCard = () => {
  const [cfg, setCfg] = useState<TvSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchTvSettings().then((s) => !cancelled && setCfg(s)).catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, []);

  const run = async (fn: () => Promise<TvSettings>, ok: string) => {
    setBusy(true);
    try { setCfg(await fn()); toast.success(ok); } catch (e: any) { toast.error(e.message || 'Não foi possível concluir.'); } finally { setBusy(false); }
  };

  const link = cfg ? tvLink(cfg.token) : '';

  const rotate = async () => {
    const yes = await confirmAction({
      message: 'Gerar uma nova chave? O link atual deixa de funcionar na hora e a TV precisará abrir o novo endereço.',
      confirmLabel: 'Gerar nova chave',
    });
    if (yes) run(rotateTvToken, 'Chave trocada. Abra o novo link na TV.');
  };

  return (
    <Card>
      <CardHeader
        title="Painel da TV"
        description="Tela para a sala de espera: fila da oficina e o que cada técnico está fazendo. Não mostra cliente, série nem valores."
        action={cfg && <Badge tone={cfg.enabled ? 'success' : 'neutral'} dot>{cfg.enabled ? 'Ligado' : 'Desligado'}</Badge>}
      />
      <CardBody className="space-y-4">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!cfg && !error && <p className="text-sm text-muted">Carregando…</p>}
        {cfg && (
          <>
            <div>
              <label htmlFor="tv-link" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-2">Endereço para abrir na TV</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="tv-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface-2 px-3 font-mono text-xs text-ink-2 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
                />
                <Button
                  variant="secondary" icon={<Copy size={16} />}
                  onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success('Link copiado.'), () => toast.error('Não foi possível copiar.'))}
                >
                  Copiar
                </Button>
                <a
                  href={link} target="_blank" rel="noreferrer"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-surface-2"
                >
                  <ExternalLink size={16} aria-hidden /> Abrir
                </a>
              </div>
              <p className="mt-2 text-xs text-muted">
                Quem tem o link vê o painel sem fazer login. Guarde-o só na TV; se vazar, gere uma nova chave.
                {!cfg.enabled && ' Com o painel desligado, o link mostra “indisponível”.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <Button
                variant={cfg.enabled ? 'secondary' : 'primary'} loading={busy} icon={<Power size={16} />}
                onClick={() => run(() => setTvEnabled(!cfg.enabled), cfg.enabled ? 'Painel desligado.' : 'Painel ligado.')}
              >
                {cfg.enabled ? 'Desligar painel' : 'Ligar painel'}
              </Button>
              <Button variant="ghost" disabled={busy} icon={<KeyRound size={16} />} onClick={rotate}>Gerar nova chave</Button>
              <span className="ml-auto hidden items-center gap-1.5 text-xs text-muted sm:flex">
                <MonitorPlay size={14} aria-hidden /> Dica: na TV, aperte <kbd className="rounded border border-line-strong px-1.5 font-mono">F</kbd> para tela cheia.
              </span>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
};
