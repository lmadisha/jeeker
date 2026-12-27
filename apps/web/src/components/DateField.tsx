'use client';

import { radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import {
  calendarDayLabel, calendarMonthLabel, calendarWeekdays, dateInRange, initialCalendarDay,
  localDateValue, monthGrid, monthOf, nextMonth, offsetCalendarDay, previousMonth,
} from '@jeeker/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Button, c, text } from '../signin/ui';
import { Picker, type PickerFieldProps } from './Picker';
import { OptionList } from './Select';

interface DateFieldProps extends PickerFieldProps {
  min?: string;
  max?: string;
  /** For a date long ago: an empty field asks for the year and the month first. */
  yearFirst?: boolean;
}

const t = en.formControls;
const dayOffsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const columns = { display: 'grid', gridTemplateColumns: `repeat(7, ${size.touchMin}px)` } as const;

export function DateField({ min, max, yearFirst, ...field }: DateFieldProps) {
  const display = field.value && (yearFirst
    ? `${Number(field.value.slice(8))} ${calendarMonthLabel(monthOf(field.value))}`
    : calendarDayLabel(field.value, true));
  return (
    <Picker {...field} placeholder={t.chooseDate} display={display} role="dialog">
      {(close, id) => <Calendar {...field} min={min} max={max} yearFirst={yearFirst} id={id} choose={(day) => {
        field.onChange(day);
        close();
      }} />}
    </Picker>
  );
}

function Calendar({ id, label, value, min, max, yearFirst, choose }: Omit<DateFieldProps, 'onChange'> & { id: string; choose: (day: string) => void }) {
  const today = localDateValue();
  const [active, setActive] = useState(() => initialCalendarDay(value, today, min, max));
  const [step, setStep] = useState<'year' | 'month' | 'day'>(yearFirst && !value ? 'year' : 'day');
  const [year, setYear] = useState(0);
  // The lists mark a year and a month only when they were opened from the calendar.
  const [reopened, setReopened] = useState(false);
  const focusDay = useRef<HTMLButtonElement>(null);
  const month = monthOf(active);
  const shown = active.slice(0, 7);
  const weeks = monthGrid(month.year, month.month);

  useLayoutEffect(() => { focusDay.current?.focus(); }, [active, step]);
  // The days need more room than the lists, and some months a row more: keep the last row in the window.
  useEffect(() => { focusDay.current?.closest('[role=dialog]')?.scrollIntoView({ block: 'nearest' }); }, [step, weeks.length]);

  const moveMonth = (direction: -1 | 1) => {
    const target = direction < 0 ? previousMonth(month) : nextMonth(month);
    const first = monthGrid(target.year, target.month).flat().find((day) => day !== null);
    if (first) setActive(initialCalendarDay(first, today, min, max));
  };

  const frame = { id, role: 'dialog', 'aria-label': label, style: { width: size.touchMin * 7 } };

  if (step === 'year') {
    const last = monthOf(max ?? today).year;
    const first = min ? monthOf(min).year : 1900;
    const years = Array.from({ length: last - first + 1 }, (_, index) => String(last - index))
      .map((each) => ({ value: each, label: each }));
    return (
      <div {...frame}>
        <OptionList key="year" id={`${id}-years`} label={t.chooseYear} searchable={t.searchYears} options={years}
          value={reopened ? String(month.year) : ''} choose={(chosen) => {
            setYear(Number(chosen));
            setStep('month');
          }} />
      </div>
    );
  }

  if (step === 'month') {
    const months = Array.from({ length: 12 }, (_, index) => {
      const each = `${year}-${String(index + 1).padStart(2, '0')}`;
      return { value: each, label: calendarMonthLabel({ year, month: index + 1 }) };
    }).filter((each) => (!min || each.value >= min.slice(0, 7)) && (!max || each.value <= max.slice(0, 7)));
    return (
      <div {...frame}>
        <OptionList key="month" id={`${id}-months`} label={t.chooseMonth} options={months}
          value={reopened ? shown : ''} choose={(chosen) => {
            const target = monthOf(chosen);
            const days = monthGrid(target.year, target.month).flat().filter((day) => day !== null);
            // The same day number, or the last day of a shorter month.
            const wanted = days[Math.min(Number(active.slice(8)), days.length) - 1]!;
            setActive(initialCalendarDay(wanted, today, min, max));
            setStep('day');
          }} />
      </div>
    );
  }

  return (
    <div {...frame}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: space[2], padding: space[2] }}>
        <Button compact label="‹" accessibleLabel={t.previousMonth} disabled={Boolean(min && shown <= min.slice(0, 7))} onClick={() => moveMonth(-1)} />
        <span aria-live="polite" style={text(type.title3)}>
          {yearFirst ? <Button compact label={calendarMonthLabel(month)}
            accessibleLabel={t.changeYear.replace('{month}', calendarMonthLabel(month))}
            onClick={() => { setReopened(true); setStep('year'); }} /> : calendarMonthLabel(month)}
        </span>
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
