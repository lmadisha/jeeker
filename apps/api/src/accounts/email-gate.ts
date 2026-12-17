import type { ServerResponse } from 'node:http';

import type { Tx } from '../db';
import { sendError } from '../http';

export type EmailVerification = (id: string) => Promise<boolean>;
export type EmailRefusal = 'email_unverified' | 'worker_email_unverified';

export function verifyEmailIn(tx: Tx): EmailVerification {
  return async (id) => {
    const { rows: [row] } = await tx.query<{ verified: boolean }>(
      'select public.user_email_verified($1) as verified', [id],
    );
    return row?.verified ?? false;
  };
}

export async function requireVerifiedEmail(
  verify: EmailVerification, actorId: string, workerId?: string,
): Promise<EmailRefusal | undefined> {
  if (!await verify(actorId)) return 'email_unverified';
  if (workerId && !await verify(workerId)) return 'worker_email_unverified';
}

export const sendEmailRefusal = (response: ServerResponse, refusal: EmailRefusal) =>
  sendError(response, 403, 'email_unverified', 'A verified email is required.',
    refusal === 'worker_email_unverified' ? { party: 'worker' } : undefined);
