import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Clock, Maximize2, Minimize2, MonitorOff, ShieldCheck, WifiOff, Wrench } from 'lucide-react';
import { cn } from '../lib/cn';
import { daysInShop, daysLabel, fetchTvBoard, groupQueue, pageOf, workingFor, type TvBoard, type TvMember, type TvTone } from '../lib/tv';

const POLL_MS = 15_000;
const PAGE_MS = 12_000;
const PAGE_SIZE = 6;

const TONE: Record<TvTone, { dot: string; bar: string; text: string }> = {
  slate: { dot: 'bg-slate-400', bar: 'border-l-slate-400', text: 'text-slate-300' },
  amber: { dot: 'bg-amber-400', bar: 'border-l-amber-400', text: 'text-amber-300' },
  orange: { dot: 'bg-orange-400', bar: 'border-l-orange-400', text: 'text-orange-300' },
  brand: { dot: 'bg-brand-400', bar: 'border-l-brand-400', text: 'text-brand-300' },
  sky: { dot: 'bg-sky-400', bar: 'border-l-sky-400', text: 'text-sky-300' },
  green: { dot: 'bg-green-400', bar: 'border-l-green-400', text: 'text-green-300' },
};

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (t: number) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const hhmmss = (t: number) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };

/** Tela cheia da TV: tema escuro, letras grandes (a escala vem do tamanho da tela), atualiza sozinha. */
const TvBoardPage = () => {
  const { token = '' } = useParams();
  const [board, setBoard] = useState<TvBoard | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'unavailable'>('loading');
  const [offline, setOffline] = useState(false);
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  const [chrome, setChrome] = useState(true); // botões/cursor visíveis só logo após mexer o mouse
  const [fullscreen, setFullscreen] = useState(false);
  const hideTimer = useRef<number | undefined>(undefined);

  // Sempre escuro e com fonte proporcional à tela (1080p ≈ 18 px; 4K ≈ 28 px).
  useEffect(() => {
    const root = document.documentElement;
    const hadDark = root.classList.contains('dark');
    const prevSize = root.style.fontSize;
    root.classList.add('dark');
    root.style.fontSize = 'clamp(14px, 0.95vw, 28px)';
    document.title = 'Painel da TV · MCI Assistência Técnica';
    return () => {
      if (!hadDark) root.classList.remove('dark');
      root.style.fontSize = prevSize;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const b = await fetchTvBoard(token);
      setOffline(false);
      if (!b) { setState('unavailable'); setBoard(null); return; }
      setBoard(b);
      setState('ok');
      setLastOk(Date.now());
    } catch {
      setOffline(true); // mantém o último quadro na tela
    }
  }, [token]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, POLL_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const pager = window.setInterval(() => setTick((t) => t + 1), PAGE_MS);
    return () => { window.clearInterval(clock); window.clearInterval(pager); };
  }, []);

  // Impede a TV de apagar a tela (quando o navegador permite).
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const request = async () => {
      try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* sem suporte: sem problema */ }
    };
    request();
    const onVisible = () => { if (!document.hidden) request(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); lock?.release().catch(() => {}); };
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'f' || e.key === 'F') toggleFullscreen(); };
    const onMove = () => {
      setChrome(true);
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setChrome(false), 3000);
    };
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousemove', onMove);
    onMove();
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousemove', onMove);
      window.clearTimeout(hideTimer.current);
    };
  }, [toggleFullscreen]);

  const columns = useMemo(() => groupQueue(board?.queue ?? [], board?.team ?? []), [board]);
  const total = board?.queue.length ?? 0;
  const inRepair = columns.find((c) => c.id === 'repair')?.items.length ?? 0;
  const ready = columns.find((c) => c.id === 'ready')?.items.length ?? 0;
  const team = useMemo(() => [...(board?.team ?? [])].sort((a, b) => Number(!!b.orderId) - Number(!!a.orderId) || a.name.localeCompare(b.name)), [board]);

  if (state !== 'ok') {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-canvas px-8 text-center text-ink">
        {state === 'loading' ? (
          <>
            <Clock size={56} className="text-muted" aria-hidden />
            <p className="text-2xl font-semibold">{offline ? 'Sem conexão. Tentando novamente…' : 'Carregando painel…'}</p>
          </>
        ) : (
          <>
            <MonitorOff size={56} className="text-muted" aria-hidden />
            <h1 className="text-3xl font-bold">Painel indisponível</h1>
            <p className="max-w-xl text-lg text-ink-2">O painel está desligado ou o link foi trocado. Peça a um administrador o link atualizado, em Equipe → Painel da TV.</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={cn('flex h-screen flex-col overflow-hidden bg-canvas text-ink', !chrome && 'cursor-none')}>
      <header className="flex items-center justify-between gap-6 border-b border-line px-8 py-4">
        <div className="flex items-center gap-4">
          <img src="/mci-logo.png" alt="MCI" className="h-12 w-auto rounded-lg bg-white p-1.5" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Acompanhamento da assistência</h1>
            <p className="text-sm text-muted">Aputure · Amaran · Creamsource · Astera</p>
          </div>
        </div>
        <div className="flex items-center gap-10">
          {[
            { label: 'Na oficina', value: total, tone: 'text-ink' },
            { label: 'Em reparo', value: inRepair, tone: 'text-brand-300' },
            { label: 'Prontos', value: ready, tone: 'text-green-300' },
          ].map((s) => (
            <div key={s.label} className="text-right">
              <p className={cn('text-4xl font-bold tabular-nums leading-none', s.tone)}>{s.value}</p>
              <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-muted">{s.label}</p>
            </div>
          ))}
          <div className="border-l border-line pl-10 text-right">
            <p className="text-5xl font-bold tabular-nums leading-none">{hhmm(now)}</p>
            <p className="mt-1 text-sm capitalize text-muted">{new Date(now).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          </div>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-[1fr_24rem] gap-5 p-5">
        {/* Fila */}
        <div className="grid min-h-0 gap-4" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
          {columns.map((col) => {
            const tone = TONE[col.tone];
            const { rows, page, pages } = pageOf(col.items, PAGE_SIZE, tick);
            return (
              <section key={col.id} aria-label={col.title} className={cn('flex min-h-0 flex-col rounded-2xl border bg-surface', col.id === 'ready' ? 'border-green-500/40' : 'border-line')}>
                <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <h2 className={cn('flex items-center gap-2 text-base font-semibold leading-tight', tone.text)}>
                    <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', tone.dot)} aria-hidden />
                    {col.title}
                  </h2>
                  <span className="rounded-full bg-surface-2 px-3 py-0.5 text-xl font-bold tabular-nums">{col.items.length}</span>
                </div>
                <ul className="min-h-0 flex-1 space-y-2.5 overflow-hidden p-3">
                  {rows.map((o, i) => (
                    <li key={o.id} className={cn('rounded-xl border border-line border-l-4 bg-surface-2 px-3.5 py-3', tone.bar)}>
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <span className="flex items-center gap-2 whitespace-nowrap font-mono text-sm font-semibold text-ink-2">
                          {col.id === 'queue' && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-sky-400 px-1.5 text-xs font-bold tabular-nums text-slate-950" aria-label={`${page * PAGE_SIZE + i + 1}º da fila`}>{page * PAGE_SIZE + i + 1}º</span>}
                          {o.id}
                        </span>
                        {o.warranty && <span className="rounded-full bg-brand-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-brand-300">Garantia</span>}
                      </div>
                      <p className="mt-1 text-lg font-semibold leading-tight">{o.model}</p>
                      <p className="mt-0.5 text-sm text-muted">
                        {o.workedBy && <span className="mr-2 inline-flex items-center gap-1 font-medium text-brand-300"><Wrench size={14} aria-hidden /> {o.workedBy}</span>}
                        {col.id === 'ready' ? <span className="inline-flex items-center gap-1 text-green-300"><CheckCircle2 size={14} aria-hidden /> Pode retirar</span> : daysLabel(daysInShop(o.entryDate, now))}
                      </p>
                    </li>
                  ))}
                  {col.items.length === 0 && <li className="pt-10 text-center text-sm text-muted">Nenhum equipamento</li>}
                </ul>
                {pages > 1 && (
                  <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-muted">
                    <span>+{col.items.length - rows.length} na fila</span>
                    <span className="tabular-nums">{page + 1}/{pages}</span>
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {/* Técnicos */}
        <aside aria-label="Na bancada agora" className="flex min-h-0 flex-col rounded-2xl border border-line bg-surface">
          <div className="flex items-center gap-2 border-b border-line px-5 py-3">
            <Wrench size={18} className="text-brand-300" aria-hidden />
            <h2 className="text-base font-semibold">Na bancada agora</h2>
          </div>
          <ul className="min-h-0 flex-1 space-y-3 overflow-hidden p-4">
            {team.slice(0, 5).map((m) => <MemberCard key={m.name + (m.orderId ?? '')} member={m} now={now} />)}
            {team.length === 0 && <li className="pt-10 text-center text-sm text-muted">Nenhum técnico cadastrado</li>}
          </ul>
        </aside>
      </main>

      <footer className="flex items-center justify-between gap-4 border-t border-line px-8 py-2 text-sm text-muted">
        <span className="flex items-center gap-2">
          {offline ? (
            <><WifiOff size={16} className="text-amber-400" aria-hidden /> <span className="text-amber-300">Sem conexão — mostrando dados das {lastOk ? hhmmss(lastOk) : '—'}</span></>
          ) : (
            <><span className="h-2 w-2 animate-pulse rounded-full bg-green-400" aria-hidden /> Ao vivo · atualizado às {lastOk ? hhmmss(lastOk) : '—'}</>
          )}
        </span>
        <span className="flex items-center gap-1.5"><ShieldCheck size={16} aria-hidden /> Seus dados não aparecem aqui · consulte sua OS pelo link do comprovante</span>
      </footer>

      <button
        type="button" onClick={toggleFullscreen} aria-label={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'} title="Tela cheia (F)"
        className={cn('fixed bottom-14 right-6 rounded-full border border-line bg-surface p-3 text-ink-2 shadow-lg transition-opacity hover:text-ink', chrome ? 'opacity-100' : 'pointer-events-none opacity-0')}
      >
        {fullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
      </button>
    </div>
  );
};

const MemberCard = ({ member: m, now }: { member: TvMember; now: number }) => {
  const working = !!m.orderId;
  const pct = m.stepsTotal > 0 ? Math.round((m.stepsDone / m.stepsTotal) * 100) : 0;
  return (
    <li className={cn('rounded-2xl border p-4', working ? 'border-brand-500/40 bg-brand-500/5' : 'border-line bg-surface-2/40')}>
      <div className="flex items-center gap-3">
        <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl font-bold', working ? 'bg-brand-600 text-white' : 'bg-surface-2 text-ink-2')} aria-hidden>
          {m.name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xl font-semibold leading-tight">{m.name}</p>
          <p className={cn('flex items-center gap-1.5 text-sm', working ? 'text-brand-300' : 'text-muted')}>
            <span className={cn('h-2 w-2 rounded-full', working ? 'animate-pulse bg-brand-400' : 'bg-slate-500')} aria-hidden />
            {working ? `Em atendimento · ${workingFor(m.startedAt, now)}` : 'Disponível'}
          </p>
        </div>
      </div>
      {working && (
        <div className="mt-3 rounded-xl bg-surface-2 p-3">
          <p className="font-mono text-sm text-muted">{m.orderId}</p>
          <p className="text-lg font-semibold leading-tight">{m.model}</p>
          {m.stepTitle && (
            <p className="mt-2 text-sm leading-snug text-ink-2">
              <span className="font-semibold text-brand-300">{m.stepPhase}</span> · {m.stepTitle}
            </p>
          )}
          {m.stepsTotal > 0 && (
            <div className="mt-3">
              <div className="h-2 overflow-hidden rounded-full bg-surface" role="img" aria-label={`${m.stepsDone} de ${m.stepsTotal} etapas concluídas`}>
                <div className="h-full rounded-full bg-brand-400 transition-all" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1 text-xs text-muted tabular-nums">{m.stepsDone} de {m.stepsTotal} etapas · {pct}%</p>
            </div>
          )}
        </div>
      )}
    </li>
  );
};

export default TvBoardPage;
