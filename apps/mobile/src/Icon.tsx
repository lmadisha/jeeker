import { icons, size } from '@jeeker/design-tokens';
import Svg, { Path } from 'react-native-svg';

export default function Icon({ name, colour, filled, size: side = size.icon }: {
  name: keyof typeof icons; colour: string; filled?: boolean; size?: number;
}) {
  return (
    <Svg width={side} height={side} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={icons[name]} fill={filled ? colour : 'none'} stroke={colour} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
