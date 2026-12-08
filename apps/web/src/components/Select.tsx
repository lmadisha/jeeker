'use client';

import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useLayoutEffect, useRef, useState } from 'react';

import { c, text } from '../signin/ui';
import { Picker, type PickerFieldProps } from './Picker';

interface Option { value: string; label: string }
export interface SelectProps extends PickerFieldProps {
  options: readonly Option[];
  placeholder?: string;
}

export function Select({ options, placeholder = en.formControls.chooseOption, ...field }: SelectProps) {
  const selected = options.find((option) => option.value === field.value);
  return (
    <Picker {...field} display={selected?.label} placeholder={placeholder} role="listbox">
      {(close, id) => (
        <OptionList id={id} label={field.label} options={options} value={field.value} choose={(value) => {
          field.onChange(value);
          close();
        }} />
      )}
    </Picker>
  );
}

function OptionList({ id, label, options, value, choose }: {
  id: string;
  label: string;
  options: readonly Option[];
  value: string;
  choose: (value: string) => void;
}) {
  const [index, setIndex] = useState(() => Math.max(0, options.findIndex((option) => option.value === value)));
  const list = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => { list.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }); }, [index]);

  return (
    <div id={id} ref={list} role="listbox" tabIndex={0} className="jk-picker-option" aria-label={label}
      aria-activedescendant={options[index] ? `${id}-${index}` : undefined}
      style={{ maxHeight: `min(${size.touchMin * 5}px, 50dvh)`, overflowY: 'auto' }}
      onKeyDown={(event) => {
        const last = options.length - 1;
        if (last < 0) return;
        switch (event.key) {
          case 'ArrowDown': setIndex(Math.min(last, index + 1)); break;
          case 'ArrowUp': setIndex(Math.max(0, index - 1)); break;
          case 'Home': setIndex(0); break;
          case 'End': setIndex(last); break;
          case 'Enter':
          case ' ': choose(options[index]!.value); break;
          default: return;
        }
        event.preventDefault();
      }}
    >
      {options.map((option, row) => {
        const selected = option.value === value;
        return (
          <div key={option.value} id={`${id}-${row}`} ref={row === index ? active : undefined} role="option"
            aria-selected={selected} onClick={() => choose(option.value)}
            style={{
              ...text(type.bodyLg), height: size.touchMin, boxSizing: 'border-box', paddingInline: space[4],
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer',
              backgroundColor: selected ? c('selected') : row === index ? c('surface') : 'transparent',
              color: c(selected ? 'onSelected' : 'text'),
              outline: row === index ? `2px solid ${c('action')}` : undefined,
              outlineOffset: -2,
            }}
          >
            {option.label}{selected && <span aria-hidden="true">✓</span>}
          </div>
        );
      })}
    </div>
  );
}
