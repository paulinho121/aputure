import { useCallback, useEffect, useRef, useState } from 'react';
import type { User as AuthUser } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import type { Role, User } from '../../types';

// Perfil (role/nome) vem da tabela profiles. Enquanto não carrega — ou se faltar —
// vale o menor acesso ('cliente'): a tela só libera a equipe depois de `profileReady`.
// (A barreira de verdade está no banco; isto só decide o que mostrar.)
const toUser = (u: AuthUser, extra: Partial<Pick<User, 'role' | 'is_master' | 'name'>> = {}): User => ({
  id: u.id,
  name: extra.name || u.user_metadata?.name || 'Usuário',
  email: u.email || '',
  role: extra.role ?? 'cliente',
  is_master: extra.is_master ?? false,
});

const ROLES: Role[] = ['admin', 'tecnico', 'atendente', 'almoxarife', 'cliente'];

export function useAuthState() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileReady, setProfileReady] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const masterLoadedFor = useRef<string | null>(null);

  const loadMaster = useCallback(async (userId: string) => {
    if (masterLoadedFor.current === userId) return;
    masterLoadedFor.current = userId;
    try {
      const { data } = await supabase.from('profiles').select('is_master, role, full_name').eq('id', userId).maybeSingle();
      const isMaster = !!data?.is_master;
      const role: Role = isMaster ? 'admin' : ROLES.includes(data?.role) ? data.role : 'cliente';
      setUser((prev) => (prev && prev.id === userId
        ? { ...prev, is_master: isMaster, role, name: (data?.full_name as string) || prev.name }
        : prev));
      setProfileReady(true);
    } catch (err) {
      masterLoadedFor.current = null;
      console.error('Falha ao carregar o perfil:', err);
      // Sem perfil carregado a pessoa segue com o acesso mínimo (cliente); libera a tela mesmo assim.
      setProfileReady(true);
    }
  }, []);

  const apply = useCallback(
    (authUser: AuthUser | null | undefined) => {
      if (!authUser) {
        masterLoadedFor.current = null;
        setProfileReady(false);
        setUser(null);
        return;
      }
      // Renovação de token não deve "piscar" perfil/nome de volta para o padrão.
      setUser((prev) => (prev?.id === authUser.id
        ? { ...prev, ...toUser(authUser, { role: prev.role, is_master: prev.is_master, name: prev.name }) }
        : toUser(authUser)));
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

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      // Link de "esqueci a senha": a pessoa chega logada, mas só para definir a nova senha.
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      apply(session?.user);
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

  /**
   * Cadastro. Sem convite a conta nasce como "cliente"; com `inviteToken` válido o banco já cria
   * a conta com o perfil do convite (a regra está no gatilho, não aqui).
   * Com "Confirm email" ligado no Supabase, não há sessão até a pessoa confirmar.
   */
  const signUp = useCallback(async (email: string, password: string, name: string, inviteToken?: string): Promise<{ needsConfirmation: boolean }> => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: inviteToken ? { name, invite_token: inviteToken } : { name }, emailRedirectTo: `${window.location.origin}/` },
    });
    if (error) throw error;
    if (data.session?.user) apply(data.session.user);
    return { needsConfirmation: !data.session };
  }, [apply]);

  const resetPassword = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/` });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    setPasswordRecovery(false);
  }, []);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    apply(null);
  }, [apply]);

  return { user, authLoading, profileReady, passwordRecovery, login, signUp, resetPassword, updatePassword, logout };
}
