import { fontFamily, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useId } from 'react';

import { Button, ErrorText, text } from '../signin/ui';

export function Stepper({ label, value, onChange, min, max, error }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  error?: string;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} style={{ display: 'grid', gap: space[2] }}>
      <span id={id} style={text(type.label)}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[4] }}>
        <Button compact label="−" accessibleLabel={en.formControls.decrease.replace('{label}', label)} disabled={value <= min} onClick={() => onChange(value - 1)} />
        <output style={{ ...text(type.title2), fontFamily: fontFamily.displayWeb }}>{value}</output>
        <Button compact label="+" accessibleLabel={en.formControls.increase.replace('{label}', label)} disabled={value >= max} onClick={() => onChange(value + 1)} />
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
