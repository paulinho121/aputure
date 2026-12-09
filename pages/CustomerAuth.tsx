import React, { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, Card, CardBody, Field, Input } from '../components/ui';
import { CustomerShell } from '../components/warranty/CustomerShell';

type Mode = 'login' | 'signup' | 'forgot';

const friendly = (msg: string) => {
  if (/invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/email not confirmed/i.test(msg)) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
  if (/already registered|already been registered/i.test(msg)) return 'Já existe uma conta com este e-mail. Use "Entrar" ou recupere a senha.';
  if (/password/i.test(msg) && /(least|short|weak)/i.test(msg)) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/rate limit|too many/i.test(msg)) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  return msg || 'Não foi possível concluir. Tente novamente.';
};

/** Entrar, criar conta e recuperar senha do cliente. */
const CustomerAuth = () => {
  const { user, login, signUp, resetPassword } = useApp();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<null | 'signup' | 'forgot'>(null);

  if (user) return <Navigate to="/minha-conta" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'signup' && name.trim().length < 3) return setError('Informe seu nome completo.');
    if (mode !== 'forgot' && password.length < 8) return setError('A senha precisa ter pelo menos 8 caracteres.');
    setBusy(true);
    try {
      if (mode === 'login') await login(email.trim(), password);
      else if (mode === 'signup') {
        const { needsConfirmation } = await signUp(email.trim(), password, name.trim());
        if (needsConfirmation) setSent('signup');
      } else {
        await resetPassword(email.trim());
        setSent('forgot');
      }
    } catch (err: any) {
      setError(friendly(err?.message));
    } finally { setBusy(false); }
  };

  if (sent) {
    return (
      <CustomerShell>
        <Card><CardBody className="py-8 text-center">
          <MailCheck size={36} className="mx-auto mb-3 text-brand-600" aria-hidden />
          <h1 className="text-lg font-semibold">Confira seu e-mail</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-muted">
            {sent === 'signup'
              ? <>Enviamos um link de confirmação para <b className="text-ink">{email}</b>. Clique nele para ativar a conta e voltar aqui.</>
              : <>Se existir uma conta com <b className="text-ink">{email}</b>, enviamos um link para criar uma nova senha.</>}
          </p>
          <p className="mt-2 text-xs text-muted">Não chegou? Veja a caixa de spam.</p>
          <Button variant="secondary" className="mt-5" onClick={() => { setSent(null); setMode('login'); }}>Voltar para entrar</Button>
        </CardBody></Card>
      </CustomerShell>
    );
  }

  const title = mode === 'login' ? 'Entrar na sua conta' : mode === 'signup' ? 'Criar sua conta' : 'Recuperar senha';

  return (
    <CustomerShell>
      <Card><CardBody>
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        <p className="mb-5 mt-1 text-sm text-muted">
          {mode === 'signup' ? 'Com a conta você cadastra seus produtos e acompanha a garantia.' : mode === 'forgot' ? 'Informe o e-mail da conta para receber o link.' : 'Veja e gerencie os produtos que você cadastrou.'}
        </p>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {mode === 'signup' && (
            <Field label="Nome completo" required>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}</Field>
          )}
          <Field label="E-mail" required>{(p) => <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" />}</Field>
          {mode !== 'forgot' && (
            <Field label="Senha" required hint={mode === 'signup' ? 'Mínimo de 8 caracteres.' : undefined}>
              {(p) => <Input {...p} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />}
            </Field>
          )}
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">{error}</p>}
          <Button type="submit" loading={busy} className="w-full">{mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Enviar link'}</Button>
        </form>

        <div className="mt-5 flex flex-col gap-2 text-sm">
          {mode === 'login' && (<>
            <button className="text-left font-medium text-brand-700 hover:underline" onClick={() => { setMode('signup'); setError(''); }}>Ainda não tenho conta — criar agora</button>
            <button className="text-left text-muted hover:underline" onClick={() => { setMode('forgot'); setError(''); }}>Esqueci minha senha</button>
          </>)}
          {mode !== 'login' && <button className="text-left font-medium text-brand-700 hover:underline" onClick={() => { setMode('login'); setError(''); }}>Já tenho conta — entrar</button>}
        </div>
      </CardBody></Card>
      <p className="mt-4 text-center text-xs text-muted">Você é da equipe? <Link to="/login" className="font-medium text-brand-700 hover:underline">Acesse por aqui</Link>.</p>
    </CustomerShell>
  );
};

export default CustomerAuth;
