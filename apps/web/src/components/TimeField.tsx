import { en } from '@jeeker/i18n';
import { halfHourSlots } from '@jeeker/shared';

import type { PickerFieldProps } from './Picker';
import { Select } from './Select';

const options = halfHourSlots.map((value) => ({ value, label: value }));

export function TimeField(props: PickerFieldProps) {
  return <Select {...props} options={options} placeholder={en.formControls.chooseTime} />;
}
