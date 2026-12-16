import type { AccountResponse, MeResponse, SettingsPatch } from '@jeeker/shared';

import type { RequestError } from './request-state';

interface SettingsState {
  me?: MeResponse;
  loading?: boolean;
  saving?: boolean;
  saved?: boolean;
  error?: RequestError;
}

/** Shared request state and retry key for both Settings renderers. */
export function settingsEditor({
  read, write, newKey, requestError,
}: {
  read: () => Promise<MeResponse>;
  write: (patch: SettingsPatch, key: string) => Promise<AccountResponse>;
  newKey: () => string;
  requestError: (error: unknown) => RequestError;
}) {
  let state: SettingsState = { loading: true };
  let retry: () => void = () => void load();
  const listeners = new Set<() => void>();

  function set(next: SettingsState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function load() {
    retry = () => void load();
    set({ loading: true });
    try {
      set({ me: await read() });
    } catch (error) {
      set({ error: requestError(error) });
    }
  }

  async function save(me: MeResponse, patch: SettingsPatch, key: string) {
    if (state.saving || state.loading) return;
    retry = () => void save(me, patch, key);
    set({ me, saving: true });
    try {
      const updated = await write(patch, key);
      set({ me: { ...me, settings: updated.settings }, saved: true });
    } catch (error) {
      set({ me, error: requestError(error) });
    }
  }

  return {
    load,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    save(patch: SettingsPatch) {
      if (state.me) void save(state.me, patch, newKey());
    },
    retry: () => retry(),
  };
}
