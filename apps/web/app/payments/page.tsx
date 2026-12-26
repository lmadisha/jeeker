import { en } from '@jeeker/i18n';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: en.payments.title };

export { PaymentsPage as default } from '../../src/Payments';
