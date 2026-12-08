'use client';

import { dark, light, motion, size } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

// Geometry from docs/brand/logo-mark-light.svg and logo-mark-dark.svg.
const letter = 'M59 49V57Q59 66 50 66H48';
const handle = 'M92 92L103 103';

export default function StartupScreen() {
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  if (hydrated) return null;

  const face = `light-dark(${light.onAction}, ${dark.onAction})`;

  return (
    <div
      className="startup-screen"
      role="status"
      aria-label={en.startupLoading}
      style={{
        backgroundColor: `light-dark(${light.canvas}, ${dark.canvas})`,
        color: `light-dark(${light.action}, ${dark.action})`,
        '--startup-duration': `${motion.startup}ms`,
      } as CSSProperties}
    >
      <svg width={size.startupMark} height={size.startupMark} viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <clipPath id="startup-glass">
            <circle cx="80" cy="80" r="9.5" />
          </clipPath>
        </defs>
        <rect width="120" height="120" rx="30" fill="currentColor" />
        <rect x="22" y="26" width="46" height="62" rx="11" fill={face} opacity=".38" transform="rotate(-12 45 57)" />
        <rect x="36" y="20" width="46" height="62" rx="11" fill={face} />
        <circle className="startup-wink" cx="59" cy="36" r="5.5" fill="currentColor" />
        <path d={letter} fill="none" stroke="currentColor" strokeWidth="7.5" strokeLinecap="round" />
        <g className="startup-lens">
          <circle cx="80" cy="80" r="20" fill="currentColor" />
          <path d={handle} stroke="currentColor" strokeWidth="15" strokeLinecap="round" />
          <g className="startup-zoom" clipPath="url(#startup-glass)">
            <circle cx="80" cy="80" r="10" fill={face} />
            <g transform="translate(80 80) scale(1.3) translate(-57 -42)">
              <circle className="startup-wink" cx="59" cy="36" r="5.5" fill="currentColor" />
              <path d={letter} fill="none" stroke="currentColor" strokeWidth="7.5" strokeLinecap="round" />
            </g>
          </g>
          <circle cx="80" cy="80" r="13" fill="none" stroke={face} strokeWidth="7" />
          <path d={handle} stroke={face} strokeWidth="8" strokeLinecap="round" />
        </g>
      </svg>
    </div>
  );
}
