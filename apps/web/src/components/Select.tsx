'use client';

import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { c, fieldSurface, text } from '../signin/ui';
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
    <Picker {...field} display={selected?.display ?? selected?.label} placeholder={placeholder} role="listbox">
      {(close, id) => (
        <OptionList id={id} label={field.label} options={options} value={field.value} searchable={searchable} choose={(value) => {
          // Like the browser's menu: the chosen option again is not a change.
          if (value !== field.value) field.onChange(value);
          close();
        }} />
      )}
    </Picker>
  );
}

export function OptionList({ id, label, options, value, searchable, choose }: {
  id: string;
  label: string;
  options: readonly Option[];
  value: string;
  searchable?: string;
  choose: (value: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(() => Math.max(0, options.findIndex((option) => option.value === value)));
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLDivElement>(null);
  const matches = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()));
  const current = matches[index];

  useLayoutEffect(() => { (search.current ?? list.current)?.focus({ preventScroll: true }); }, []);
  // Not a layout effect: Picker must have moved the popup inside the window first.
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }); }, [current]);

  return (
    <>
      {searchable && (
        <div style={{ padding: space[2] }}>
          <input type="search" ref={search} aria-label={searchable} placeholder={searchable} value={query}
            className="jk-field-trigger" style={{ ...fieldSurface(), width: '100%' }}
            onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (current) choose(current.value);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                list.current?.focus();
              }
            }}
          />
        </div>
      )}
      <div id={id} ref={list} role="listbox" tabIndex={0} className="jk-picker-option" aria-label={label}
        aria-activedescendant={current ? `${id}-${index}` : undefined}
        style={{ maxHeight: `min(${size.touchMin * 5}px, 50dvh)`, overflowY: 'auto' }}
        onKeyDown={(event) => {
          if (!current) return;
          switch (event.key) {
            case 'ArrowDown': setIndex(Math.min(matches.length - 1, index + 1)); break;
            case 'ArrowUp': setIndex(Math.max(0, index - 1)); break;
            case 'Home': setIndex(0); break;
            case 'End': setIndex(matches.length - 1); break;
            case 'Enter':
            case ' ': choose(current.value); break;
            default: return;
          }
          event.preventDefault();
        }}
      >
        {matches.map((option, row) => {
          const selected = option.value === value;
          return (
            <div key={option.value} id={`${id}-${row}`} ref={row === index ? active : undefined} role="option"
              aria-selected={selected} onClick={() => choose(option.value)}
              style={{
                ...text(type.bodyLg), minHeight: size.touchMin, boxSizing: 'border-box', paddingInline: space[4],
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer',
                backgroundColor: selected ? c('selected') : row === index ? c('surface') : c('clear'),
                color: c(selected ? 'onSelected' : 'text'),
                outline: row === index ? `2px solid ${c('focus')}` : undefined,
                outlineOffset: -2,
              }}
            >
              {option.label}{selected && <span aria-hidden="true">✓</span>}
            </div>
          );
        })}
      </div>
      {searchable && matches.length === 0 && (
        <div role="status" style={{ ...text(type.body), color: c('textSecondary'), padding: space[4] }}>
          {en.formControls.noMatches}
        </div>
      )}
    </>
  );
}
