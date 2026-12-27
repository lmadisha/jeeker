'use client';

import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useEffect, useRef, type CSSProperties } from 'react';

import { c, text } from './signin/ui';

const t = en.webError;
const button: CSSProperties = {
  ...text(type.button), display: 'grid', alignItems: 'center', boxSizing: 'border-box', minHeight: size.controlLg,
  borderRadius: radius.full, border: 'none', padding: `${space[2]}px ${space[6]}px`, textDecoration: 'none',
};
const filled = { ...button, color: c('onAction'), backgroundColor: c('action') };

/** With retry: a crash. Without: page not found. It needs no provider, so that a crash cannot break it too. */
export function WebErrorPage({ retry }: { retry?: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const crashed = Boolean(retry);
  useEffect(() => { if (crashed) heading.current?.focus(); }, [crashed]);

  return (
    <main style={{
      minHeight: 'var(--jk-page-min-height, 100dvh)', boxSizing: 'border-box', padding: size.screenMargin,
      display: 'grid', alignContent: 'center', justifyContent: 'center', gridTemplateColumns: `minmax(0, ${size.formMax}px)`,
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: space[4], textAlign: 'center', overflowWrap: 'anywhere' }}>
        {/* A set height holds the text still while the picture loads, and keeps it in view on a low window. */}
        <img src="/logo-error.svg" alt={t.logoAlt} width={272} height={400}
          style={{ alignSelf: 'center', width: 'auto', height: 'min(400px, 35dvh)' }} />
        <h1 ref={heading} tabIndex={-1} style={{ ...text(type.title1), fontFamily: fontFamily.displayWeb, margin: 0 }}>
          {crashed ? t.errorTitle : t.notFoundTitle}
        </h1>
        <p style={{ ...text(type.bodyLg), margin: 0, color: c('textSecondary') }}>{crashed ? t.errorBody : t.notFoundBody}</p>
        {retry && <button type="button" className="jk-btn jk-btn-primary" onClick={retry} style={filled}>{en.screenState.retry}</button>}
        {/* A plain link: it loads the app fresh. */}
        <a href="/" className={retry ? 'jk-btn' : 'jk-btn jk-btn-primary'}
          style={retry ? { ...button, color: c('link') } : filled}>{t.home}</a>
      </div>
    </main>
  );
}
