import { radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import {
  calendarDayLabel, calendarMonthLabel, calendarWeekdays, dateInRange, initialCalendarDay,
  localDateValue, monthGrid, monthOf, nextMonth, previousMonth,
} from '@jeeker/shared';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

import { Button, useTheme } from '../signin/ui';
import { Picker, type PickerFieldProps } from './Picker';

interface DateFieldProps extends PickerFieldProps { min?: string; max?: string }

const t = en.formControls;

export function DateField({ min, max, ...field }: DateFieldProps) {
  return (
    <Picker {...field} placeholder={t.chooseDate} display={field.value && calendarDayLabel(field.value, true)}>
      {(close) => <Calendar {...field} min={min} max={max} onChange={(day) => {
        field.onChange(day);
        close();
      }} />}
    </Picker>
  );
}

function Calendar({ value, min, max, onChange }: DateFieldProps) {
  const { colours } = useTheme();
  const { fontScale } = useWindowDimensions();
  const cellWidth = Math.max(size.touchMin, Math.ceil(size.dayCell * fontScale));
  const gridWidth = cellWidth * 7;
  const today = localDateValue();
  const [month, setMonth] = useState(() => monthOf(initialCalendarDay(value, today, min, max)));
  const [chosen, setChosen] = useState(value);
  const monthLabel = calendarMonthLabel(month);
  const weeks = monthGrid(month.year, month.month);
  const first = weeks[0]?.find((day) => day !== null);
  const shown = first?.slice(0, 7) ?? '';
  const canConfirm = Boolean(chosen && dateInRange(chosen, min, max));

  return (
    <ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[4], paddingBottom: space[2] }}>
        <Button compact label="‹" accessibleLabel={t.previousMonth} disabled={Boolean(min && shown <= min.slice(0, 7))} onPress={() => setMonth(previousMonth(month))} />
        <Text accessibilityLiveRegion="polite" style={{ ...type.title3, flexShrink: 1, textAlign: 'center', color: colours.text }}>{monthLabel}</Text>
        <Button compact label="›" accessibleLabel={t.nextMonth} disabled={Boolean(max && shown >= max.slice(0, 7))} onPress={() => setMonth(nextMonth(month))} />
      </View>
      <ScrollView horizontal contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <View style={{ width: gridWidth }}>
          <View style={{ flexDirection: 'row' }}>
            {calendarWeekdays.map((weekday) => <Text key={weekday} style={{ ...type.caption, width: cellWidth, textAlign: 'center', color: colours.textSecondary }}>{weekday}</Text>)}
          </View>
          {weeks.map((week, index) => (
            <View key={index} style={{ flexDirection: 'row' }}>
              {week.map((day, column) => {
                if (!day) return <View key={column} style={{ width: cellWidth }} />;
                const disabled = !dateInRange(day, min, max);
                const selected = !disabled && day === chosen;
                return (
                  <Pressable
                    key={day} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled, selected }}
                    accessibilityLabel={calendarDayLabel(day, true)} onPress={() => setChosen(day)}
                    style={{ width: cellWidth, minHeight: size.touchMin, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <View style={{
                      minWidth: size.dayCell, minHeight: size.dayCell, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: selected ? colours.action : colours.clear,
                      borderWidth: day === today ? 1 : 0, borderColor: colours.interactiveBoundary,
                    }}>
                      <Text style={{ ...type.body, color: disabled ? colours.textSecondary : selected ? colours.onAction : colours.text, textDecorationLine: disabled ? 'line-through' : 'none' }}>{Number(day.slice(8))}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={{ padding: space[4] }}>
        <Button
          label={canConfirm ? t.setDate.replace('{date}', calendarDayLabel(chosen)) : t.setDatePlaceholder}
          disabled={!canConfirm}
          onPress={() => onChange(chosen)}
        />
      </View>
    </ScrollView>
  );
}
