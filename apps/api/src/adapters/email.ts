import type { EmailKind } from '../email/templates';
import { configureSmtpEmail } from './email.smtp';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailAdapter {
  send(message: EmailMessage, kind?: EmailKind): Promise<void>;
}

/** Only the development entry supplies a fake factory. */
export function createEmailAdapter(env: NodeJS.ProcessEnv, createFake?: () => EmailAdapter) {
  if (env.EMAIL_PROVIDER === 'fake') return createFake?.();
  if (env.EMAIL_PROVIDER === 'smtp') return configureSmtpEmail(env);
}
