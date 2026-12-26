import { en } from '@jeeker/i18n';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: en.myJobs.title };

export { MyJobsPage as default } from '../../src/MyJobs';
