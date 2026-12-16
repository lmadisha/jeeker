import { cssColour, fontFamily, size } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';

import AccountDeletionGate from '../src/AccountDeletionGate';
import { ConnectionNotice } from '../src/components/ScreenState';
import { SessionProvider } from '../src/session';
import StartupScreen from '../src/StartupScreen';
import '../src/signin/signin.css';
import '../src/startup-screen.css';

export const metadata: Metadata = { title: en.appName };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      style={{
        colorScheme: 'light dark',
        backgroundColor: cssColour('canvas'),
        color: cssColour('text'),
        accentColor: cssColour('action'),
        fontFamily: fontFamily.textWeb,
        '--jk-touch-min': `${size.touchMin}px`,
        '--jk-focus': cssColour('focus'),
        '--jk-action-hover': cssColour('actionHover'),
        '--jk-placeholder': cssColour('textSecondary'),
      } as CSSProperties}
    >
      <body style={{ margin: 'unset' }}>
        <StartupScreen />
        <SessionProvider><AccountDeletionGate><ConnectionNotice />{children}</AccountDeletionGate></SessionProvider>
      </body>
    </html>
  );
}
