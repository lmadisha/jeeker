import type { ServerResponse } from 'node:http';

import type { Tx } from '../db';
import { sendError } from '../http';

export type PhoneRefusal = 'phone_required' | 'worker_phone_required';

export function hasPhoneIn(tx: Tx) {
  return async (id: string) => {
    const { rows: [row] } = await tx.query<{ present: boolean }>('select public.user_has_phone($1) as present', [id]);
    return row?.present ?? false;
  };
}

export async function requirePhone(
  hasPhone: (id: string) => Promise<boolean>, actorId: string, workerId?: string,
): Promise<PhoneRefusal | undefined> {
  if (!await hasPhone(actorId)) return 'phone_required';
  if (workerId && !await hasPhone(workerId)) return 'worker_phone_required';
}

export const sendPhoneRefusal = (response: ServerResponse, refusal: PhoneRefusal) =>
  sendError(response, 403, 'phone_required', 'A verified mobile number is required.',
    refusal === 'worker_phone_required' ? { party: 'worker' } : undefined);
