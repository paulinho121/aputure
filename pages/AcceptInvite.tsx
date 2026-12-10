import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LinkIcon, MailCheck, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Badge, Button, Card, CardBody, Field, Input } from '../components/ui';
import { acceptInvite, fetchInviteInfo, REASON_MESSAGE, type InviteInfo, type InviteReason } from '../lib/invites';
import { friendlyAuthError } from '../lib/authErrors';
import { ROLE_HINT, ROLE_LABEL } from '../lib/permissions';

type Mode = 'new' | 'existing';

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="flex min-h-screen flex-col items-center justify-center bg-canvas p-4 py-8 text-ink">
    <div className="w-full max-w-md">
      <div className="mb-6 flex flex-col items-center">
        <img src="/mci-logo.png" alt="MCI" className="h-16 w-auto" />
        <p className="mt-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted">Assistência Técnica</p>
      </div>
      {children}
      <p className="mt-6 text-center text-xs text-muted">&copy; {new Date().getFullYear()} MCI. Acesso somente por convite.</p>
    </div>
  </div>
);

/** Abre pelo link que o administrador enviou: cria a conta (ou usa a que já existe) já com o perfil do convite. */
const AcceptInvite = () => {
  const { token = '' } = useParams();
  const { user, login, logout, signUp } = useApp();
  const navigate = useNavigate();

  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState<Mode>('new');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');

  useEffect(() => {
    let cancelled = false;
    setInfo(null); setLoadError(''); setSentTo(''); setError(''); setMode('new'); setPassword('');
    fetchInviteInfo(token)
      .then((i) => {
        if (cancelled) return;
        setInfo(i);
        if (i.valid) { setName(i.name ?? ''); setEmail(i.email ?? ''); }
      })
      .catch(() => !cancelled && setLoadError('Não foi possível verificar o convite agora. Confira a internet e tente de novo.'));
    return () => { cancelled = true; };
  }, [token]);

  /** Depois de virar equipe, recarrega para o app ler o perfil novo do zero. */
  const enter = () => {
    window.location.hash = '#/';
    window.location.reload();
  };

  const run = async (fn: () => Promise<void>) => {
    setError(''); setBusy(true);
    try { await fn(); } catch (err: any) { setError(friendlyAuthError(err?.message)); } finally { setBusy(false); }
  };

  const createAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3) return setError('Informe seu nome completo.');
    if (password.length < 8) return setError('A senha precisa ter pelo menos 8 caracteres.');
    run(async () => {
      const { needsConfirmation } = await signUp(email.trim(), password, name.trim(), token);
      if (needsConfirmation) setSentTo(email.trim());
      else navigate('/', { replace: true });
    });
  };

  const submitExisting = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return setError('Informe a sua senha.');
    run(async () => {
      await login(email.trim(), password);
      await acceptInvite(token);
      enter();
    });
  };

  const acceptLoggedIn = () => run(async () => { await acceptInvite(token); enter(); });

  // ----- estados de carregamento / inválido -----
  if (loadError) {
    return <Frame><Card><CardBody className="py-8 text-center">
      <TriangleAlert size={34} className="mx-auto mb-3 text-amber-600" aria-hidden />
      <p className="text-sm text-ink-2">{loadError}</p>
      <Button className="mt-4" variant="secondary" onClick={() => window.location.reload()}>Tentar de novo</Button>
    </CardBody></Card></Frame>;
  }
  if (!info) {
    return <Frame><Card><CardBody className="py-10 text-center text-sm text-muted" role="status">Verificando o convite…</CardBody></Card></Frame>;
  }
  if (!info.valid) {
    return <Frame><Card><CardBody className="py-8 text-center">
      <LinkIcon size={34} className="mx-auto mb-3 text-muted" aria-hidden />
      <h1 className="text-lg font-semibold">Convite indisponível</h1>
      <p className="mx-auto mt-2 max-w-xs text-sm text-muted">{REASON_MESSAGE[(info as { reason: InviteReason }).reason]}</p>
      <Link to="/login" className="mt-5 inline-block text-sm font-medium text-brand-700 hover:underline">Ir para o login</Link>
    </CardBody></Card></Frame>;
  }

  // ----- aguardando confirmação de e-mail -----
  if (sentTo) {
    return <Frame><Card><CardBody className="py-8 text-center">
      <MailCheck size={36} className="mx-auto mb-3 text-brand-600" aria-hidden />
      <h1 className="text-lg font-semibold">Confira seu e-mail</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted">
        Enviamos um link de confirmação para <b className="text-ink">{sentTo}</b>. Clique nele para ativar a conta e depois entre no sistema com o seu e-mail e senha.
      </p>
      <p className="mt-2 text-xs text-muted">Não chegou? Veja a caixa de spam. Se você já tinha conta com este e-mail, use a opção abaixo.</p>
      <div className="mt-5 flex flex-col items-center gap-2">
        <Link to="/login" className="text-sm font-medium text-brand-700 hover:underline">Ir para o login</Link>
        <button className="text-sm text-muted hover:underline" onClick={() => { setSentTo(''); setMode('existing'); setError(''); }}>Já tenho conta com este e-mail</button>
      </div>
    </CardBody></Card></Frame>;
  }

  const roleBadge = (
    <div className="mb-5 rounded-xl border border-line bg-surface-2 p-3">
      <div className="flex items-center gap-2">
        <ShieldCheck size={18} className="text-brand-600" aria-hidden />
        <span className="text-sm font-medium text-ink">Você foi convidado como</span>
        <Badge tone="success">{ROLE_LABEL[info.role]}</Badge>
      </div>
      <p className="mt-1.5 text-xs text-muted">{ROLE_HINT[info.role]}</p>
    </div>
  );

  // ----- já está logado -----
  if (user) {
    const mismatch = !!info.email && info.email.toLowerCase() !== user.email.toLowerCase();
    return <Frame><Card><CardBody>
      <h1 className="text-xl font-bold tracking-tight">Aceitar convite</h1>
      <p className="mb-4 mt-1 text-sm text-muted">Você está conectado como <b className="text-ink">{user.email}</b>.</p>
      {roleBadge}
      {mismatch && <p role="alert" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">Este convite é para <b>{info.email}</b>. Saia e entre com esse e-mail.</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">{error}</p>}
      <Button className="w-full" loading={busy} disabled={mismatch} onClick={acceptLoggedIn}>Aceitar e entrar na equipe</Button>
      <button className="mt-3 w-full text-center text-sm text-muted hover:underline" onClick={() => logout()}>Sair e usar outra conta</button>
    </CardBody></Card></Frame>;
  }

  // ----- criar conta / usar conta existente -----
  const bound = !!info.email;
  return (
    <Frame>
      <Card><CardBody>
        <h1 className="text-xl font-bold tracking-tight">{mode === 'new' ? 'Criar seu acesso' : 'Entrar e aceitar o convite'}</h1>
        <p className="mb-4 mt-1 text-sm text-muted">
          {mode === 'new' ? 'Preencha os dados abaixo. O convite vale uma única vez.' : 'Use o e-mail e a senha da sua conta atual.'}
        </p>
        {roleBadge}
        <form onSubmit={mode === 'new' ? createAccount : submitExisting} className="space-y-4" noValidate>
          {mode === 'new' && (
            <Field label="Nome completo" required>{(p) => <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="name" />}</Field>
          )}
          <Field label="E-mail" required hint={bound ? 'Definido pelo convite.' : undefined}>
            {(p) => <Input {...p} type="email" value={email} readOnly={bound} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" />}
          </Field>
          <Field label="Senha" required hint={mode === 'new' ? 'Mínimo de 8 caracteres.' : undefined}>
            {(p) => <Input {...p} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'new' ? 'new-password' : 'current-password'} />}
          </Field>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">{error}</p>}
          <Button type="submit" loading={busy} className="w-full">{mode === 'new' ? 'Criar conta e entrar' : 'Entrar e aceitar'}</Button>
        </form>
        <button
          className="mt-4 text-left text-sm font-medium text-brand-700 hover:underline"
          onClick={() => { setMode(mode === 'new' ? 'existing' : 'new'); setError(''); setPassword(''); }}
        >
          {mode === 'new' ? 'Já tenho conta neste sistema' : 'Ainda não tenho conta — criar agora'}
        </button>
      </CardBody></Card>
    </Frame>
  );
};

export default AcceptInvite;
