import { en } from '@jeeker/i18n';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: en.bookings.title };

export { MyBookingsPage as default } from '../../src/Bookings';
