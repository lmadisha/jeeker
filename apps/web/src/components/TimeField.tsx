import { en } from '@jeeker/i18n';
import { halfHourSlots } from '@jeeker/shared';

import type { PickerFieldProps } from './Picker';
import { Select } from './Select';

const options = halfHourSlots.map((value) => ({ value, label: value }));

export function TimeField({ savedTime, ...props }: PickerFieldProps & { savedTime?: string }) {
  const choices = savedTime && !halfHourSlots.includes(savedTime)
    ? [...options, { value: savedTime, label: savedTime }].sort((a, b) => a.value.localeCompare(b.value))
    : options;
  return <Select {...props} options={choices} placeholder={en.formControls.chooseTime} />;
}
