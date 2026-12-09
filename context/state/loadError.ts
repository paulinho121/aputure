import { toast } from '../../components/ui/Toast';

/** Falha de carregamento: registra e avisa uma vez, em vez de falhar em silêncio. */
export const loadFailed = (what: string, error: unknown) => {
  console.error(`Falha ao carregar ${what}:`, error);
  toast.error(`Não foi possível carregar ${what}. Verifique a conexão e recarregue a página.`);
};
