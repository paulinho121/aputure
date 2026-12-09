import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Button, Card, CardBody, Field, Input, toast } from '../ui';

/** Tela cheia mostrada quando a pessoa chega pelo link "esqueci a senha". */
export const SetNewPassword = () => {
  const { updatePassword, logout } = useApp();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return setErr('A senha precisa ter pelo menos 8 caracteres.');
    if (pw !== pw2) return setErr('As senhas não são iguais.');
    setBusy(true); setErr('');
    try { await updatePassword(pw); toast.success('Senha atualizada.'); }
    catch (e2: any) { setErr(e2?.message || 'Não foi possível atualizar a senha.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <Card className="w-full max-w-sm"><CardBody>
        <KeyRound className="mb-3 text-brand-600" size={28} aria-hidden />
        <h1 className="text-xl font-bold">Crie uma nova senha</h1>
        <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
          <Field label="Nova senha" hint="Mínimo de 8 caracteres.">{(p) => <Input {...p} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />}</Field>
          <Field label="Repita a senha">{(p) => <Input {...p} type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />}</Field>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <Button type="submit" loading={busy} className="w-full">Salvar nova senha</Button>
          <button type="button" onClick={() => logout()} className="w-full text-center text-sm text-muted hover:underline">Cancelar</button>
        </form>
      </CardBody></Card>
    </div>
  );
};
