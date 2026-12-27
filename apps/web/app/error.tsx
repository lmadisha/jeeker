'use client';

import { WebErrorPage } from '../src/WebErrorPage';

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return <WebErrorPage retry={retry} />;
}
