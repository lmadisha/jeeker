import { Field } from '../signin/ui';
import type { PickerFieldProps } from './Picker';

export function NumberField({ onChange, prefix, decimals, ...field }: PickerFieldProps & { prefix?: string; decimals: 0 | 2 }) {
  const pattern = decimals ? /^\d*(?:\.\d{0,2})?$/ : /^\d*$/;
  return <Field {...field} inlineError prefix={prefix} keyboardType={decimals ? 'decimal-pad' : 'number-pad'} onChangeText={(input) => {
    const value = input.replace(',', '.');
    if (pattern.test(value)) onChange(value);
  }} />;
}
