import { Field } from '../signin/ui';
import type { PickerFieldProps } from './Picker';

export function NumberField({ onChange, prefix, decimals, ...field }: PickerFieldProps & { prefix?: string; decimals: 0 | 2 }) {
  const pattern = decimals ? /^\d*(?:\.\d{0,2})?$/ : /^\d*$/;
  return <Field {...field} prefix={prefix} inputMode={decimals ? 'decimal' : 'numeric'} onChange={(event) => {
    const value = event.target.value.replace(',', '.');
    if (pattern.test(value)) onChange(value);
  }} />;
}
