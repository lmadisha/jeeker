import { apiUnreachable, subscribeToApiReachability } from '@jeeker/api-client';
import { useSyncExternalStore } from 'react';

export function useOffline() {
  return useSyncExternalStore(subscribeToApiReachability, apiUnreachable);
}
