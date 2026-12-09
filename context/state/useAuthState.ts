import { useCallback, useEffect, useRef, useState } from 'react';
import type { User as AuthUser } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import type { User } from '../../types';

// `role` ainda não vem do banco: o sistema tem um único perfil operacional.
// Só `is_master` (tabela profiles) diferencia permissões hoje.
const toUser = (u: AuthUser, isMaster = false): User => ({
  id: u.id,
  name: u.user_metadata?.name || 'Usuário',
  email: u.email || '',
  role: 'admin',
  is_master: isMaster,
});

export function useAuthState() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const masterLoadedFor = useRef<string | null>(null);

  const loadMaster = useCallback(async (userId: string) => {
    if (masterLoadedFor.current === userId) return;
    masterLoadedFor.current = userId;
    try {
      const { data } = await supabase.from('profiles').select('is_master').eq('id', userId).maybeSingle();
      setUser((prev) => (prev && prev.id === userId ? { ...prev, is_master: !!data?.is_master } : prev));
    } catch (err) {
      masterLoadedFor.current = null;
      console.error('Falha ao carregar o perfil:', err);
    }
  }, []);

  const apply = useCallback(
    (authUser: AuthUser | null | undefined) => {
      if (!authUser) {
        masterLoadedFor.current = null;
        setUser(null);
        return;
      }
      // Renovação de token não deve "piscar" is_master de volta para falso.
      setUser((prev) => (prev?.id === authUser.id ? { ...prev, ...toUser(authUser, prev.is_master) } : toUser(authUser)));
      // Não se faz chamada ao Supabase dentro do callback de auth (risco de deadlock).
      setTimeout(() => loadMaster(authUser.id), 0);
    },
    [loadMaster],
  );

  useEffect(() => {
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => active && apply(data.session?.user))
      .catch((err) => console.error('Falha ao restaurar a sessão:', err))
      .finally(() => active && setAuthLoading(false));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) apply(session?.user);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [apply]);

  const login = useCallback(
    async (email: string, password: string) => {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      apply(data.user);
    },
    [apply],
  );

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    apply(null);
  }, [apply]);

  return { user, authLoading, login, logout };
}
