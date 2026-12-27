import { icons, size } from '@jeeker/design-tokens';

export default function Icon({ name, filled }: { name: keyof typeof icons; filled?: boolean }) {
  return (
    <svg width={size.icon} height={size.icon} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[name]} />
    </svg>
  );
}
