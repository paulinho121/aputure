import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { captureError } from '../lib/monitoring';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Última rede de proteção: um erro numa tela não deixa o sistema em branco. */
class ErrorBoundary extends Component<Props, State> {
  public state: State = { error: null };

  public static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro não tratado:', error, info.componentStack);
    captureError(error, { componentStack: info.componentStack });
  }

  public render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-8 text-center shadow-pop">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
            <AlertTriangle size={24} />
          </div>
          <h1 className="text-lg font-semibold text-ink">Algo deu errado nesta tela</h1>
          <p className="mt-2 text-sm text-muted">
            Seus dados não foram afetados. Recarregue a página; se o problema se repetir, envie a mensagem abaixo ao suporte.
          </p>
          <pre className="mt-4 max-h-32 overflow-auto rounded-lg bg-surface-2 p-3 text-left text-xs text-ink-2">
            {error.message}
          </pre>
          <button
            onClick={() => window.location.reload()}
            className="mt-6 h-10 rounded-lg bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Recarregar página
          </button>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
