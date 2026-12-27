import { en } from '@jeeker/i18n';
import type { Metadata } from 'next';

import { documentTheme } from '../src/document-theme';
import { WebErrorPage } from '../src/WebErrorPage';
import '../src/signin/signin.css';

export const metadata: Metadata = { title: `${en.webError.notFoundTitle} · ${en.appName}` };

/** Answers every address that matches no route, outside the layout and its sign-in check. */
export default function GlobalNotFound() {
  return (
    <html lang="en" style={documentTheme}>
      <body style={{ margin: 'unset' }}>
        <WebErrorPage />
      </body>
    </html>
  );
}
