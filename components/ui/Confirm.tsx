import React, { useEffect, useState } from 'react';
import { ConfirmDialog } from './Modal';

interface Options {
  title?: string;
  message: React.ReactNode;
  confirmLabel?: string;
  /** Ação destrutiva: botão vermelho e ícone de alerta. */
  danger?: boolean;
}
interface Pending extends Options {
  resolve: (ok: boolean) => void;
}

// Mesmo padrão do toast: função global, sem hook nem provider nas telas.
let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/**
 * Substitui window.confirm: `if (!(await confirmAction({ message: '...' }))) return;`
 * Resolve `true` ao confirmar e `false` ao cancelar/fechar.
 */
export const confirmAction = (options: Options): Promise<boolean> =>
  new Promise((resolve) => {
    pending?.resolve(false); // um pedido novo cancela o anterior
    pending = { ...options, resolve };
    emit();
  });

/** Monte uma única vez, perto da raiz. */
export const ConfirmHost = () => {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  const settle = (ok: boolean) => {
    pending?.resolve(ok);
    pending = null;
    emit();
  };

  return (
    <ConfirmDialog
      open={!!pending}
      title={pending?.title ?? 'Confirmar ação'}
      message={pending?.message}
      confirmLabel={pending?.confirmLabel}
      danger={pending?.danger}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  );
};
