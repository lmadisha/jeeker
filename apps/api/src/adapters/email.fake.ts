import type { EmailAdapter, EmailMessage } from './email';
import type { EmailKind } from '../email/templates';

export class FakeEmailAdapter implements EmailAdapter {
  readonly sent: EmailMessage[] = [];

  constructor(private readonly log: (kind: string) => void = console.log) {}

  async send(message: EmailMessage, kind?: EmailKind) {
    this.sent.push(message);
    if (kind) this.log(kind);
  }
}
