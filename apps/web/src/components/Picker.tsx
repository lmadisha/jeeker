'use client';

import { radius, shadow, size, space } from '@jeeker/design-tokens';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { c, fieldDescription, FieldFrame, fieldSurface } from '../signin/ui';
import './picker.css';

export interface PickerFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** true: marked invalid, the message stands elsewhere on the page. */
  error?: boolean | string;
  hint?: string;
  inline?: boolean;
  /** The normal field, its label only spoken. */
  hideLabel?: boolean;
  disabled?: boolean;
  /** Id of a text elsewhere on the page. */
  describedBy?: string;
}

export function Picker({ label, display, placeholder, error, hint, inline, hideLabel, disabled, describedBy, role, children }: {
  label: string;
  display?: string;
  placeholder: string;
  error?: boolean | string;
  hint?: string;
  inline?: boolean;
  hideLabel?: boolean;
  disabled?: boolean;
  describedBy?: string;
  role: 'listbox' | 'dialog';
  children: (close: () => void, id: string) => ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const spokenLabel = inline || hideLabel;

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        // Keep the outside pointer from taking focus back from the trigger.
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [open]);

  // The popup is still there when this runs, so the focus is too. A disabled button cannot take it.
  useLayoutEffect(() => {
    if (!open || !disabled) return;
    if (root.current?.contains(document.activeElement)) root.current.focus();
    setOpen(false);
  }, [open, disabled]);

  useLayoutEffect(() => {
    if (!open || !overlay.current) return;
    const popup = overlay.current;
    const place = () => {
      popup.style.left = '0px';
      const right = popup.getBoundingClientRect().right;
      popup.style.left = `${Math.min(0, document.documentElement.clientWidth - space[2] - right)}px`;
    };
    place();
    popup.scrollIntoView({ block: 'nearest' });
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  const control = (
    <div ref={root} tabIndex={-1} style={{ position: 'relative' }} onBlur={(event) => {
      if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        close();
      }
    }}>
      <button
        id={id}
        ref={trigger}
        type="button"
        disabled={disabled}
        className="jk-field-trigger"
        aria-haspopup={role}
        aria-expanded={open}
        aria-controls={open ? `${id}-picker` : undefined}
        aria-label={spokenLabel ? `${label}, ${display || placeholder}` : undefined}
        aria-labelledby={spokenLabel ? undefined : `${id}-label ${id}-value`}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={[fieldDescription(id, hint, error), describedBy].filter(Boolean).join(' ') || undefined}
        onClick={() => {
          if (open) close();
          else setOpen(true);
        }}
        style={{ ...fieldSurface(error, disabled), ...(inline ? { border: 0, padding: 0, minHeight: size.touchMin, minWidth: size.touchMin, gap: space[2] } : {}), cursor: disabled ? 'default' : 'pointer', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', textAlign: 'left' }}
      >
        <span id={`${id}-value`} style={{ minWidth: 0, overflowWrap: 'anywhere', color: c(display && !disabled ? 'text' : 'textSecondary') }}>{display || placeholder}</span>
        <span aria-hidden="true">⌄</span>
      </button>
      {open && (
        <div ref={overlay} className="jk-picker-popup" style={{
          '--jk-overlay-shadow': shadow.overlay,
          position: 'absolute',
          zIndex: 1,
          top: `calc(100% + ${space[2]}px)`,
          width: inline ? size.contextColumn : role === 'dialog' ? 'max-content' : '100%',
          maxWidth: `calc(100vw - ${space[2] * 2}px)`,
          boxSizing: 'border-box',
          borderRadius: role === 'dialog' ? radius.lg : radius.md,
          border: `1px solid ${c('borderStrong')}`,
          backgroundColor: c('elevated'),
          overflow: 'auto',
        } as CSSProperties}>
          {children(close, `${id}-picker`)}
        </div>
      )}
    </div>
  );
  return inline ? control : <FieldFrame id={id} label={hideLabel ? undefined : label} hint={hint} error={error}>{control}</FieldFrame>;
}
