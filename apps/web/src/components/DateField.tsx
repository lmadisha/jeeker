'use client';

import { radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import {
  calendarDayLabel, calendarMonthLabel, calendarWeekdays, dateInRange, initialCalendarDay,
  localDateValue, monthGrid, monthOf, nextMonth, offsetCalendarDay, previousMonth,
} from '@jeeker/shared';
import { useLayoutEffect, useRef, useState } from 'react';

import { Button, c, text } from '../signin/ui';
import { Picker, type PickerFieldProps } from './Picker';

interface DateFieldProps extends PickerFieldProps { min?: string; max?: string }

const t = en.formControls;
const dayOffsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const columns = { display: 'grid', gridTemplateColumns: `repeat(7, ${size.touchMin}px)` } as const;

export function DateField({ min, max, ...field }: DateFieldProps) {
  return (
    <Picker {...field} placeholder={t.chooseDate} display={field.value && calendarDayLabel(field.value, true)} role="dialog">
      {(close, id) => <Calendar {...field} min={min} max={max} id={id} choose={(day) => {
        field.onChange(day);
        close();
      }} />}
    </Picker>
  );
}

function Calendar({ id, label, value, min, max, choose }: Omit<DateFieldProps, 'onChange'> & { id: string; choose: (day: string) => void }) {
  const today = localDateValue();
  const [active, setActive] = useState(() => initialCalendarDay(value, today, min, max));
  const focusDay = useRef<HTMLButtonElement>(null);
  const month = monthOf(active);
  const shown = active.slice(0, 7);
  const weeks = monthGrid(month.year, month.month);

  useLayoutEffect(() => { focusDay.current?.focus(); }, [active]);

  const moveMonth = (direction: -1 | 1) => {
    const target = direction < 0 ? previousMonth(month) : nextMonth(month);
    const first = monthGrid(target.year, target.month).flat().find((day) => day !== null);
    if (first) setActive(initialCalendarDay(first, today, min, max));
  };

  return (
    <div id={id} role="dialog" aria-label={label} style={{ width: size.touchMin * 7 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[2], padding: space[2] }}>
        <Button compact label="‹" accessibleLabel={t.previousMonth} disabled={Boolean(min && shown <= min.slice(0, 7))} onClick={() => moveMonth(-1)} />
        <span aria-live="polite" style={text(type.title3)}>{calendarMonthLabel(month)}</span>
        <Button compact label="›" accessibleLabel={t.nextMonth} disabled={Boolean(max && shown >= max.slice(0, 7))} onClick={() => moveMonth(1)} />
      </div>
      <div role="grid" aria-label={calendarMonthLabel(month)}>
        <div role="row" style={columns}>
          {calendarWeekdays.map((weekday) => <span key={weekday} role="columnheader" style={{ ...text(type.caption), textAlign: 'center', color: c('textSecondary') }}>{weekday}</span>)}
        </div>
        {weeks.map((week, index) => (
          <div key={index} role="row" style={columns}>
            {week.map((day, column) => {
              const disabled = !day || !dateInRange(day, min, max);
              const selected = !disabled && day === value;
              return (
                <div key={day ?? column} role="gridcell" aria-selected={day ? selected : undefined}>
                  {day && <button
                    ref={day === active ? focusDay : undefined}
                    type="button" className="jk-picker-option" tabIndex={day === active ? 0 : -1}
                    disabled={disabled} aria-label={calendarDayLabel(day, true)}
                    aria-current={day === today ? 'date' : undefined} data-date={day}
                    onClick={() => choose(day)}
                    onKeyDown={(event) => {
                      const offset = dayOffsets[event.key];
                      if (offset === undefined) return;
                      event.preventDefault();
                      setActive(initialCalendarDay(offsetCalendarDay(day, offset), today, min, max));
                    }}
                    style={{
                      width: size.touchMin, minHeight: size.touchMin, display: 'grid', placeItems: 'center',
                      padding: 0, border: 0, background: c('clear'), borderRadius: radius.full,
                      cursor: disabled ? 'default' : 'pointer',
                    }}
                  >
                    <span aria-hidden="true" style={{
                      ...text(type.body), minWidth: size.dayCell, minHeight: size.dayCell, borderRadius: radius.full,
                      display: 'grid', placeItems: 'center', boxSizing: 'border-box',
                      border: day === today ? `1px solid ${c('interactiveBoundary')}` : undefined,
                      backgroundColor: selected ? c('action') : c('clear'),
                      color: c(disabled ? 'textSecondary' : selected ? 'onAction' : 'text'),
                      textDecoration: disabled ? 'line-through' : undefined,
                    }}>{Number(day.slice(8))}</span>
                  </button>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
