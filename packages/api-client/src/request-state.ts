/** The UI states derived from a request, independent of its renderer. */
export type RequestError = { status?: number; code?: string; message?: string; details?: Record<string, unknown> };

/** No answer, a refusal for too many requests, or a server fault: the same request may go again with the same key. */
export function canSendAgain({ status }: { status?: number }) {
  return status === 0 || status === 429 || (status ?? 0) >= 500;
}

export function requestState({ error, loading, empty }: {
  error?: RequestError;
  loading?: boolean;
  empty?: boolean;
}) {
  if (error) {
    if (error.code === 'network_error' || error.status === 0) return 'offline';
    if (error.status === 403 || ['id_not_verified', 'email_unverified', 'permission_denied', 'forbidden'].includes(error.code ?? '')) return 'notAllowed';
    return 'error';
  }
  if (loading) return 'loading';
  return empty ? 'empty' : 'ready';
}

/** A permission denial can also mean a wrong role or record, even for a level-2 action. */
export function accountPrerequisite(error: RequestError) {
  if (error.code === 'email_unverified') return error.details?.party === 'worker' ? 'workerEmail' : 'email';
  if (error.code === 'id_not_verified') return 'verifyId';
  if (error.code === 'permission_denied' || !error.details?.permission) return undefined;
  if (error.details.level_required === 1) return 'basicDetails';
  if (error.details.level_required === 2) return 'verifyId';
  return undefined;
}

let unreachable = false;
let latestResult = 0;
let nextRequest = 0;
const listeners = new Set<() => void>();

export const apiUnreachable = () => unreachable;
export const browserOffline = () => (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine === false;

export function subscribeToApiReachability(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function beginReachabilityCheck() {
  const request = ++nextRequest;
  return (failed: boolean) => {
    if (request < latestResult) return;
    latestResult = request;
    if (failed === unreachable) return;
    unreachable = failed;
    for (const listener of listeners) listener();
  };
}
