import { useCallback, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { settingsFromRow } from '../../lib/mappers';
import type { Settings } from '../../types';
import { loadFailed } from './loadError';

export function useSettingsState() {
  const [settings, setSettings] = useState<Settings | null>(null);

  const fetchSettings = useCallback(async () => {
    try {
      const { data, error } = await supabase.from('settings').select('*').eq('id', 'global').maybeSingle();
      if (error) throw error;
      if (data) setSettings(settingsFromRow(data));
    } catch (err) {
      loadFailed('as configurações', err);
    }
  }, []);

  const updateSettings = useCallback(
    async (updates: Partial<Settings>) => {
      const { error } = await supabase
        .from('settings')
        .update({
          tech_name: updates.techName,
          tech_email: updates.techEmail,
          tech_phone: updates.techPhone,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 'global');
      if (error) throw error;
      await fetchSettings();
    },
    [fetchSettings],
  );

  const reset = useCallback(() => setSettings(null), []);
  return { settings, fetchSettings, updateSettings, reset };
}
