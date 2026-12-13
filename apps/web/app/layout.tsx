import { dark, light } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ConnectionNotice } from '../src/components/ScreenState';
import { SessionProvider } from '../src/session';
import StartupScreen from '../src/StartupScreen';
import '../src/startup-screen.css';

export const metadata: Metadata = { title: en.appName };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      style={{
        colorScheme: 'light dark',
        backgroundColor: `light-dark(${light.canvas}, ${dark.canvas})`,
      }}
    >
      <body style={{ margin: 'unset' }}>
        <StartupScreen />
        <SessionProvider><ConnectionNotice />{children}</SessionProvider>
      </body>
    </html>
  );
}
