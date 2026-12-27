import { icons, size } from '@jeeker/design-tokens';

export default function Icon({ name, filled, size: side = size.icon }: { name: keyof typeof icons; filled?: boolean; size?: number }) {
  return (
    <svg width={side} height={side} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[name]} />
    </svg>
  );
}
