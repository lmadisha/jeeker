'use client';

import { apiUnreachable, subscribeToApiReachability } from '@jeeker/api-client';
import { useSyncExternalStore } from 'react';

function subscribe(listener: () => void) {
  const unsubscribe = subscribeToApiReachability(listener);
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    unsubscribe();
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useConnectionState() {
  return useSyncExternalStore(subscribe,
    () => !navigator.onLine ? 'offline' : apiUnreachable() ? 'unreachable' : 'online',
    () => 'online');
}

export function useOffline() {
  return useConnectionState() !== 'online';
}
