import { size, space } from '@jeeker/design-tokens';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Title } from './signin/ui';

/** The look of the one icon link beside a title. */
export const iconLinkStyle = { width: size.touchMin, height: size.touchMin, alignItems: 'center', justifyContent: 'center' } as const;

export default function MainTitle({ children, action }: { children: string; action: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}>
      <View style={{ flex: 1 }}>
        <Title>{children}</Title>
      </View>
      {action}
    </View>
  );
}
