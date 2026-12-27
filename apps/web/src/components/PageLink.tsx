import { size, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { c, text } from '../signin/ui';

/** A link to another page, at the start of its line. Without children it says "Back". */
export default function PageLink({ href, className, children = en.push.back }: {
  href: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Link href={href} className={className ? `jk-btn ${className}` : 'jk-btn'} style={{
      ...text(type.button), alignSelf: 'flex-start', justifySelf: 'start', display: 'grid', alignItems: 'center',
      minHeight: size.touchMin, color: c('link'),
    }}>{children}</Link>
  );
}
