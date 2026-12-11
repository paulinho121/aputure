/**
 * Supabase falso em memória: só o que os hooks do sistema usam. Registra cada
 * chamada para os testes conferirem o que foi enviado ao banco.
 */
type Row = Record<string, any>;
type Result = { data: any; error: { message: string } | null };

export interface Call { table: string; op: string; payload?: any; filters: [string, string, any][]; range?: [number, number] }

export function createFakeSupabase(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = JSON.parse(JSON.stringify(seed));
  const calls: Call[] = [];
  const rpcCalls: { name: string; args: any }[] = [];
  const rpcHandlers: Record<string, (args: any) => Result | void> = {};
  const failures: { table?: string; op?: string; rpc?: string; message: string; times?: number }[] = [];
  // Gatilhos: o banco real registra histórico/extrato por trigger; o demo emula isto aqui.
  type WriteHook = (table: string, op: 'insert' | 'update' | 'delete', before: Row | null, after: Row | null) => void;
  const writeHooks: WriteHook[] = [];
  const fire: WriteHook = (t, op, before, after) => writeHooks.forEach((h) => h(t, op, before, after));
  let authListener: ((event: string, session: any) => void) | null = null;
  let session: any = null;
  let seq = 1000;

  const takeFailure = (match: (f: (typeof failures)[number]) => boolean) => {
    const i = failures.findIndex(match);
    if (i < 0) return null;
    const f = failures[i];
    if (f.times !== undefined && --f.times <= 0) failures.splice(i, 1);
    return { message: f.message };
  };

  function builder(table: string) {
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: any;
    const filters: [string, string, any][] = [];
    let range: [number, number] | undefined;
    let single: 'single' | 'maybe' | null = null;
    const orders: [string, boolean][] = [];

    const run = (): Result => {
      calls.push({ table, op, payload, filters: [...filters], range });
      const err = takeFailure((f) => (!f.table || f.table === table) && (!f.op || f.op === op) && !f.rpc);
      if (err) return { data: null, error: err };

      const rows = (tables[table] ??= []);
      const match = (r: Row) =>
        filters.every(([c, k, v]) => {
          switch (k) {
            case 'eq': return r[c] === v;
            case 'neq': return r[c] !== v;
            case 'gte': return r[c] >= v;
            case 'lte': return r[c] <= v;
            case 'is': return v === null ? r[c] == null : r[c] === v;
            default: return Array.isArray(v) && v.includes(r[c]);
          }
        });

      if (op === 'insert') {
        const list = (Array.isArray(payload) ? payload : [payload]).map((p: Row) => ({ id: p.id ?? `gen-${seq++}`, ...p }));
        rows.push(...list);
        list.forEach((r) => fire(table, 'insert', null, r));
        return { data: single ? list[0] : list, error: null };
      }
      if (op === 'update') {
        rows.filter(match).forEach((r) => {
          const before = { ...r };
          Object.assign(r, payload);
          fire(table, 'update', before, r);
        });
        return { data: null, error: null };
      }
      if (op === 'delete') {
        const gone = rows.filter(match);
        tables[table] = rows.filter((r) => !match(r));
        gone.forEach((r) => fire(table, 'delete', r, null));
        return { data: null, error: null };
      }
      let out = rows.filter(match);
      for (const [col, asc] of [...orders].reverse()) {
        out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
      }
      if (range) out = out.slice(range[0], range[1] + 1);
      if (single === 'maybe') return { data: out[0] ?? null, error: null };
      if (single === 'single') return { data: out[0] ?? null, error: out[0] ? null : { message: 'no rows' } };
      return { data: out, error: null };
    };

    const b: any = {
      select: () => b,
      insert: (p: any) => { op = 'insert'; payload = p; return b; },
      update: (p: any) => { op = 'update'; payload = p; return b; },
      delete: () => { op = 'delete'; return b; },
      eq: (c: string, v: any) => { filters.push([c, 'eq', v]); return b; },
      in: (c: string, v: any[]) => { filters.push([c, 'in', v]); return b; },
      is: (c: string, v: any) => { filters.push([c, 'is', v]); return b; },
      neq: (c: string, v: any) => { filters.push([c, 'neq', v]); return b; },
      gte: (c: string, v: any) => { filters.push([c, 'gte', v]); return b; },
      lte: (c: string, v: any) => { filters.push([c, 'lte', v]); return b; },
      order: (c: string, o?: { ascending?: boolean }) => { orders.push([c, o?.ascending !== false]); return b; },
      range: (f: number, t: number) => { range = [f, t]; return b; },
      limit: (n: number) => { range = [0, n - 1]; return b; },
      maybeSingle: () => { single = 'maybe'; return b; },
      single: () => { single = 'single'; return b; },
      then: (resolve: any, reject: any) => Promise.resolve(run()).then(resolve, reject),
    };
    return b;
  }

  // Tempo real (Supabase Realtime) de mentira: os testes disparam eventos com emitRealtime().
  type Chan = { name: string; handlers: { table: string; cb: (p: any) => void }[]; status?: (s: string) => void; on: (...a: any[]) => Chan; subscribe: (cb?: (s: string) => void) => Chan; unsubscribe: () => void };
  const channels: Chan[] = [];
  const channel = (name: string): Chan => {
    const ch: Chan = {
      name, handlers: [],
      on: (_type: string, filter: { table: string }, cb: (p: any) => void) => { ch.handlers.push({ table: filter.table, cb }); return ch; },
      subscribe: (cb?: (s: string) => void) => { ch.status = cb; channels.push(ch); queueMicrotask(() => cb?.('SUBSCRIBED')); return ch; },
      unsubscribe: () => { const i = channels.indexOf(ch); if (i >= 0) channels.splice(i, 1); },
    };
    return ch;
  };
  const emitRealtime = (table: string, payload: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new?: any; old?: any }) => {
    for (const ch of [...channels]) for (const h of ch.handlers) if (h.table === table) h.cb(payload);
  };
  const setRealtimeStatus = (s: string) => { for (const ch of [...channels]) ch.status?.(s); };

  const client = {
    channel,
    removeChannel: async (ch: Chan) => { ch.unsubscribe(); return 'ok'; },
    from: builder,
    rpc: (name: string, args: any) => {
      rpcCalls.push({ name, args });
      const err = takeFailure((f) => f.rpc === name);
      if (err) return Promise.resolve({ data: null, error: err });
      return Promise.resolve(rpcHandlers[name]?.(args) ?? { data: true, error: null });
    },
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: (cb: any) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe: () => { authListener = null; } } } };
      },
      signInWithPassword: async ({ email }: any) => {
        session = { user: { id: 'u1', email, user_metadata: { name: 'Técnico' } } };
        authListener?.('SIGNED_IN', session);
        return { data: { user: session.user }, error: null };
      },
      signOut: async () => { session = null; authListener?.('SIGNED_OUT', null); return { error: null }; },
      signUp: async ({ email, options }: any) => {
        calls.push({ table: 'auth', op: 'signUp', payload: { email, options }, filters: [] });
        return { data: { user: { id: 'new', email }, session: null }, error: null };
      },
      resetPasswordForEmail: async (email: string, options: any) => {
        calls.push({ table: 'auth', op: 'resetPassword', payload: { email, options }, filters: [] });
        return { error: null };
      },
      updateUser: async (attrs: any) => { calls.push({ table: 'auth', op: 'updateUser', payload: attrs, filters: [] }); return { error: null }; },
    },
  };

  return {
    client, tables, calls, rpcCalls, rpcHandlers, channels, emitRealtime, setRealtimeStatus,
    onWrite: (h: WriteHook) => { writeHooks.push(h); },
    failOn: (f: (typeof failures)[number]) => failures.push(f),
    signedInAs: (email = 'a@b.c', name = 'Técnico', id = 'u1') => { session = { access_token: 'demo-token', user: { id, email, user_metadata: { name } } }; },
  };
}
