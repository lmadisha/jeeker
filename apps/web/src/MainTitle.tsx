import { size, space } from '@jeeker/design-tokens';
import type { ReactNode } from 'react';

import { c, Title } from './signin/ui';

/** The look of the one icon link beside a title. */
export const iconLinkStyle = {
  position: 'relative', display: 'inline-grid', placeItems: 'center', flexShrink: 0,
  width: size.touchMin, height: size.touchMin, color: c('text'),
} as const;

export default function MainTitle({ children, action }: { children: string; action: ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
      <Title>{children}</Title>
      {action}
    </div>
  );
}
