import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useState } from 'react';
import { FlatList, Pressable, Text, View, useWindowDimensions } from 'react-native';

import { Field, useTheme } from '../signin/ui';
import { Picker, type PickerFieldProps } from './Picker';

interface Option { value: string; label: string; display?: string }
export interface SelectProps extends PickerFieldProps {
  options: readonly Option[];
  placeholder?: string;
  searchable?: string;
}

export function Select({ options, searchable, placeholder = en.formControls.chooseOption, ...field }: SelectProps) {
  const selected = options.find((option) => option.value === field.value);
  return (
    <Picker {...field} display={selected?.display ?? selected?.label} placeholder={placeholder}>
      {(close) => (
        <OptionList options={options} value={field.value} searchable={searchable} choose={(value) => {
          field.onChange(value);
          close();
        }} />
      )}
    </Picker>
  );
}

function OptionList({ options, value, searchable, choose }: {
  options: readonly Option[];
  value: string;
  searchable?: string;
  choose: (value: string) => void;
}) {
  const { colours } = useTheme();
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const matches = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));
  const index = options.findIndex((option) => option.value === value);

  return (
    <>
      {searchable && (
        <View style={{ paddingHorizontal: space[4], paddingBottom: space[2] }}>
          <Field label={searchable} value={query} onChangeText={setQuery} autoCorrect={false} />
        </View>
      )}
      <FlatList
        data={matches}
        initialScrollIndex={!searchable && index > 0 ? index : undefined}
        getItemLayout={searchable ? undefined : (_, row) => ({ index: row, length: size.touchMin, offset: row * size.touchMin })}
        keyExtractor={(option) => option.value}
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0, maxHeight: height / 2 }}
        ListEmptyComponent={searchable ? (
          <Text accessibilityLiveRegion="polite" style={{ ...type.body, color: colours.textSecondary, padding: space[4] }}>
            {en.formControls.noMatches}
          </Text>
        ) : undefined}
        renderItem={({ item }) => {
          const selected = item.value === value;
          const colour = selected ? colours.onSelected : colours.text;
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={item.label}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => choose(item.value)}
              style={({ pressed }) => ({
                minHeight: size.touchMin, paddingHorizontal: space[4], flexDirection: 'row',
                alignItems: 'center', justifyContent: 'space-between',
                backgroundColor: selected ? colours.selected : pressed ? colours.surface : 'transparent',
              })}
            >
              <Text style={{ ...type.bodyLg, color: colour, flex: 1 }}>{item.label}</Text>
              {selected && <Text accessible={false} style={{ ...type.bodyLg, color: colour }}>✓</Text>}
            </Pressable>
          );
        }}
      />
    </>
  );
}
