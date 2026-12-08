import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { FlatList, Pressable, Text, useWindowDimensions } from 'react-native';

import { useTheme } from '../signin/ui';
import { Picker, type PickerFieldProps } from './Picker';

interface Option { value: string; label: string }
export interface SelectProps extends PickerFieldProps {
  options: readonly Option[];
  placeholder?: string;
}

export function Select({ options, placeholder = en.formControls.chooseOption, ...field }: SelectProps) {
  const { colours } = useTheme();
  const { height } = useWindowDimensions();
  const index = options.findIndex((option) => option.value === field.value);
  return (
    <Picker {...field} display={options[index]?.label} placeholder={placeholder}>
      {(close) => (
        <FlatList
          data={options}
          initialScrollIndex={index > 0 ? index : undefined}
          getItemLayout={(_, row) => ({ index: row, length: size.touchMin, offset: row * size.touchMin })}
          keyExtractor={(option) => option.value}
          style={{ flexGrow: 0, maxHeight: height / 2 }}
          renderItem={({ item }) => {
            const selected = item.value === field.value;
            const colour = selected ? colours.onSelected : colours.text;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel={item.label}
                accessibilityState={{ selected, checked: selected }}
                onPress={() => { field.onChange(item.value); close(); }}
                style={({ pressed }) => ({
                  height: size.touchMin, paddingHorizontal: space[4], flexDirection: 'row',
                  alignItems: 'center', justifyContent: 'space-between',
                  backgroundColor: selected ? colours.selected : pressed ? colours.surface : 'transparent',
                })}
              >
                <Text style={{ ...type.bodyLg, color: colour }}>{item.label}</Text>
                {selected && <Text accessible={false} style={{ ...type.bodyLg, color: colour }}>✓</Text>}
              </Pressable>
            );
          }}
        />
      )}
    </Picker>
  );
}
