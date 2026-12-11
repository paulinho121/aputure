import React, { useEffect, useId, useRef } from 'react';
import { X, AlertTriangle } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Button, IconButton } from './Button';

const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };

/**
 * Diálogo modal sobre o elemento nativo <dialog>: o navegador cuida do foco
 * preso dentro do modal, do Esc e de deixar o resto da página inerte.
 */
export const Modal = ({
  open,
  onClose,
  title,
  description,
  size = 'md',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: keyof typeof widths;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      document.body.style.overflow = 'hidden';
    }
    if (!open && dialog.open) dialog.close();
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // clique no fundo escurecido (o próprio <dialog>) fecha
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        'm-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-pop',
        'backdrop:bg-black/50 backdrop:backdrop-blur-[2px] open:animate-scale-in',
        widths[size],
      )}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-ink">{title}</h2>
              {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
            </div>
            <IconButton label="Fechar" size="sm" onClick={onClose}>
              <X size={16} />
            </IconButton>
          </header>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line bg-surface-2/50 px-6 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
};

/** Substitui window.confirm: mostra o que será afetado e pede confirmação. */
export const ConfirmDialog = ({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  danger,
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) => (
  <Modal
    open={open}
    onClose={onCancel}
    title={title}
    size="sm"
    footer={
      <>
        <Button variant="secondary" onClick={onCancel} disabled={loading}>
          Cancelar
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </>
    }
  >
    <div className="flex gap-3">
      {danger && (
        <div className="h-fit shrink-0 rounded-full bg-red-50 p-2 text-red-600 dark:bg-red-500/15">
          <AlertTriangle size={20} aria-hidden />
        </div>
      )}
      <div className="text-sm text-ink-2">{message}</div>
    </div>
  </Modal>
);

/**
 * Casca para modais com conteúdo próprio: dá a um painel existente o
 * comportamento de diálogo (foco preso, Esc, fundo inerte, rolagem travada)
 * sem reescrever o que há dentro. O modal é "aberto" enquanto estiver montado.
 */
export const ModalShell = ({ onClose, label, children }: { onClose: () => void; label?: string; children: React.ReactNode }) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none items-center justify-center bg-transparent p-4 text-ink backdrop:bg-black/50 open:flex open:animate-fade-in"
    >
      {children}
    </dialog>
  );
};
