import React, { useId } from 'react';
import { cn } from '../../lib/cn';

const control =
  'w-full rounded-lg border bg-surface text-ink text-sm placeholder:text-muted ' +
  'transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25 ' +
  'disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted';

const border = (invalid?: boolean) => (invalid ? 'border-red-500' : 'border-line-strong');

/** Rótulo + controle + dica/erro, com os ids ligados para acessibilidade. */
export const Field = ({
  label,
  hint,
  error,
  required,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  /** Recebe o id gerado para ligar o rótulo ao controle. */
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => React.ReactNode;
}) => {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error || hint;
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-wide text-ink-2">
        {label}
        {required && <span className="ml-0.5 text-red-600 dark:text-red-400" aria-hidden>*</span>}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? noteId : undefined })}
      {note && (
        <p id={noteId} className={cn('text-xs', error ? 'text-red-600' : 'text-muted')}>
          {note}
        </p>
      )}
    </div>
  );
};

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  ({ className, invalid, ...rest }, ref) => (
    <input ref={ref} className={cn(control, border(invalid), 'h-10 px-3', className)} {...rest} />
  ),
);
Input.displayName = 'Input';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(
  ({ className, invalid, ...rest }, ref) => (
    <select ref={ref} className={cn(control, border(invalid), 'h-10 px-3', className)} {...rest} />
  ),
);
Select.displayName = 'Select';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  ({ className, invalid, rows = 3, ...rest }, ref) => (
    <textarea ref={ref} rows={rows} className={cn(control, border(invalid), 'px-3 py-2', className)} {...rest} />
  ),
);
Textarea.displayName = 'Textarea';
