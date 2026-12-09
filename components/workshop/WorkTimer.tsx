import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play, Timer } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, toast } from '../ui';
import {
  fetchOpenWork, fetchWorkSessions, formatDuration, secondsByUser, sessionSeconds, startWork, stopWork, totalSeconds,
} from '../../lib/team';
import type { WorkSession } from '../../types';

/**
 * Cronômetro de bancada: o técnico inicia/pausa o trabalho na OS e o sistema soma
 * o tempo por pessoa. Cada pessoa só tem um cronômetro aberto por vez (garantido no banco).
 */
export const WorkTimer = ({
  orderId, userId, canWork, onChanged,
}: { orderId: string; userId: string; canWork: boolean; onChanged?: () => void }) => {
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [open, setOpen] = useState<WorkSession[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, o] = await Promise.all([fetchWorkSessions(orderId), fetchOpenWork()]);
      setSessions(s);
      setOpen(o);
    } catch (err) {
      console.error('Falha ao carregar o tempo de trabalho:', err);
    }
  }, [orderId]);

  useEffect(() => { void load(); }, [load]);

  const mine = open.find((s) => s.userId === userId);
  const runningHere = !!mine && mine.orderId === orderId;
  const others = open.filter((s) => s.userId !== userId && s.orderId === orderId);

  // Relógio só corre enquanto alguém está cronometrando esta OS.
  useEffect(() => {
    if (!runningHere && others.length === 0) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [runningHere, others.length]);

  const total = useMemo(() => totalSeconds(sessions, now), [sessions, now]);
  const perUser = useMemo(() => secondsByUser(sessions, now), [sessions, now]);

  const run = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
      setNow(Date.now());
      onChanged?.();
      if (okMsg) toast.success(okMsg);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível atualizar o cronômetro.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Tempo de trabalho"
        description={total > 0 ? `${formatDuration(total)} nesta OS` : 'Nenhum tempo registrado ainda'}
        action={
          canWork && (runningHere ? (
            <Button variant="secondary" size="sm" icon={<Pause size={14} />} loading={busy} onClick={() => run(stopWork, 'Cronômetro pausado.')}>
              Pausar
            </Button>
          ) : (
            <Button size="sm" icon={<Play size={14} />} loading={busy} onClick={() => run(() => startWork(orderId))}>
              {mine ? 'Trocar para esta OS' : 'Iniciar trabalho'}
            </Button>
          ))
        }
      />
      <CardBody className="space-y-3">
        {runningHere && mine && (
          <div className="flex items-center gap-3 rounded-lg bg-brand-50 px-4 py-3 dark:bg-brand-500/15" role="timer" aria-live="off">
            <Timer size={20} className="text-brand-600" aria-hidden />
            <span className="font-mono text-2xl font-semibold tabular-nums text-ink">{formatDuration(sessionSeconds(mine, now), true)}</span>
            <span className="text-sm text-ink-2">trabalhando agora</span>
          </div>
        )}
        {mine && !runningHere && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
            Seu cronômetro está aberto na {mine.orderId}. Ao iniciar aqui, ele é encerrado e o tempo é salvo lá.
          </p>
        )}
        {others.map((s) => (
          <p key={s.id} className="text-sm text-ink-2">
            <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-green-500 align-middle" aria-hidden />
            {s.userName} está trabalhando nesta OS desde {new Date(s.startedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
          </p>
        ))}
        {perUser.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Tempo por pessoa">
            {perUser.map((u) => (
              <li key={u.userId} className="rounded-full bg-surface-2 px-3 py-1 text-xs text-ink-2">
                {u.userName}: <b className="font-semibold text-ink">{formatDuration(u.seconds)}</b>
              </li>
            ))}
          </ul>
        )}
        {!canWork && <p className="text-xs text-muted">Seu perfil só acompanha a bancada; o cronômetro é dos técnicos.</p>}
      </CardBody>
    </Card>
  );
};
