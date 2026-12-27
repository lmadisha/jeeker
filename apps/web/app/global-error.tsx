'use client';

import { en } from '@jeeker/i18n';

import { documentTheme } from '../src/document-theme';
import { WebErrorPage } from '../src/WebErrorPage';
import '../src/signin/signin.css';

/** Replaces the root layout when that is what failed. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" style={documentTheme}>
      <body style={{ margin: 'unset' }}>
        <title>{`${en.webError.errorTitle} · ${en.appName}`}</title>
        <WebErrorPage retry={retry} />
      </body>
    </html>
  );
}
