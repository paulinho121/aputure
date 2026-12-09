const PAGE = 1000; // limite padrão do Supabase/PostgREST por consulta

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/**
 * Lê TODAS as linhas de uma consulta, página a página. Sem isso, o Supabase
 * devolve no máximo 1.000 linhas e o resto some em silêncio.
 * A consulta precisa ter `.order(...)` estável para a paginação não repetir/pular.
 */
export async function fetchAll<T = any>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}
