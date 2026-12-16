'use client';

import { emptyOfflineQueue, type OfflineQueue } from '@jeeker/api-client';
import { size, space } from '@jeeker/design-tokens';
import { en, offlineRefusalText } from '@jeeker/i18n';
import { useSyncExternalStore } from 'react';

import { Button, ErrorText } from './signin/ui';

const getEmpty = () => emptyOfflineQueue;
const subscribeEmpty = () => () => {};

export function useQueueSnapshot(queue?: OfflineQueue) {
  return useSyncExternalStore(queue?.subscribe ?? subscribeEmpty, queue?.getSnapshot ?? getEmpty, getEmpty);
}

export function OfflineWriteNotice({ queue }: { queue?: OfflineQueue }) {
  const { refused } = useQueueSnapshot(queue);
  const failure = refused[0];
  return failure ? <aside style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: space[2], paddingInline: size.screenMargin }}>
    <ErrorText>{offlineRefusalText(failure.kind, failure.code, failure.reason)}</ErrorText>
    <Button quiet label={en.offlineQueue.dismiss} onClick={() => queue?.dismiss(failure.key)} />
  </aside> : null;
}
