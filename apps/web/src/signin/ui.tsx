'use client';

import { dark, fontFamily, light, radius, size, space, type } from '@jeeker/design-tokens';
import { useId, type CSSProperties, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';

import './signin.css';

export const c = (role: keyof typeof light) => `light-dark(${light[role]}, ${dark[role]})`;
export const text = (t: (typeof type)[keyof typeof type]): CSSProperties => ({
  fontSize: t.fontSize,
  lineHeight: `${t.lineHeight}px`,
  fontWeight: Number(t.fontWeight),
  letterSpacing: t.letterSpacing,
});

export function Screen({ children }: { children: ReactNode }) {
  return (
    <main
      style={
        {
          '--jk-focus': c('focus'),
          '--jk-action-hover': c('actionHover'),
          minHeight: '100dvh',
          boxSizing: 'border-box',
          padding: size.screenMargin,
          display: 'flex',
          justifyContent: 'center',
          color: c('text'),
          fontFamily: fontFamily.textWeb,
        } as CSSProperties
      }
    >
      <div style={{ width: '100%', maxWidth: size.formMax, display: 'flex', flexDirection: 'column', gap: space[4], justifyContent: 'center' }}>
        {children}
      </div>
    </main>
  );
}

export function Title({ children }: { children: string }) {
  return <h1 style={{ ...text(type.title1), fontFamily: fontFamily.displayWeb, margin: 0 }}>{children}</h1>;
}

export function Body({ children }: { children: string }) {
  return <p style={{ ...text(type.bodyLg), margin: 0, color: c('textSecondary') }}>{children}</p>;
}

export function Button({
  label,
  onClick,
  disabled,
  quiet,
  submit,
  compact,
  accessibleLabel,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  quiet?: boolean;
  submit?: boolean;
  compact?: boolean;
  accessibleLabel?: string;
}) {
  return (
    <button
      type={submit ? 'submit' : 'button'}
      className={compact ? 'jk-btn jk-btn-secondary' : quiet ? 'jk-btn' : 'jk-btn jk-btn-primary'}
      aria-label={accessibleLabel}
      onClick={onClick}
      disabled={disabled}
      style={{
        ...text(type.button),
        minHeight: compact ? size.touchMin : size.controlLg,
        borderRadius: radius.full,
        border: compact ? `1px solid ${c('interactiveBoundary')}` : 'none',
        width: compact ? size.touchMin : undefined,
        '--jk-secondary-hover': c('surface'),
        '--jk-focus': compact ? c('action') : undefined,
        padding: compact ? 0 : `0 ${space[6]}px`,
        color: compact ? c(disabled ? 'textSecondary' : 'text') : quiet ? (disabled ? c('textTertiary') : c('link')) : disabled ? c('textSecondary') : c('onAction'),
        backgroundColor: compact ? disabled ? c('surface') : 'transparent' : quiet ? 'transparent' : disabled ? c('surface') : c('action'),
      } as CSSProperties}
    >
      {label}
    </button>
  );
}

export function FieldFrame({ id, label, hint, error, children }: {
  id: string;
  label: string;
  hint?: string;
  error?: boolean | string;
  children: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
      <label id={`${id}-label`} htmlFor={id} style={{ ...text(type.label), color: c('text') }}>{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} style={{ ...text(type.body), margin: 0, color: c('textSecondary') }}>{hint}</p>}
      {typeof error === 'string' && <ErrorText id={`${id}-error`}>{error}</ErrorText>}
    </div>
  );
}

export function fieldDescription(id: string, hint?: string, error?: boolean | string) {
  return [hint && `${id}-hint`, typeof error === 'string' && error && `${id}-error`].filter(Boolean).join(' ') || undefined;
}

export function fieldSurface(error?: boolean | string, disabled?: boolean): CSSProperties {
  return {
    ...text(type.bodyLg),
    '--jk-focus': c('action'),
    minHeight: size.controlLg,
    boxSizing: 'border-box',
    borderRadius: radius.md,
    border: `${error ? 2 : 1}px solid ${error ? c('error') : c('interactiveBoundary')}`,
    padding: `0 ${space[4]}px`,
    color: c('text'),
    backgroundColor: disabled ? c('surface') : 'transparent',
  } as CSSProperties;
}

export function Field({ id: inputId, label, error, hint, prefix, style, ...input }: Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> & {
  label: string;
  error?: boolean | string;
  hint?: string;
  prefix?: ReactNode;
}) {
  const generatedId = useId();
  const id = inputId ?? generatedId;
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error}>
      <div className="jk-field" style={{ ...fieldSurface(error, input.disabled), display: 'flex', alignItems: 'center' }}>
        {prefix && (
          <div aria-hidden={typeof prefix === 'string' ? true : undefined}
            style={{ borderInlineEnd: `1px solid ${c('borderStrong')}`, paddingInlineEnd: space[3], marginInlineEnd: space[3] }}>
            {prefix}
          </div>
        )}
        <input
          id={id}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={fieldDescription(id, hint, error)}
          {...input}
          style={{
            ...text(typeof prefix === 'string' ? type.display : type.bodyLg),
            fontFamily: typeof prefix === 'string' ? fontFamily.displayWeb : 'inherit',
            flex: 1,
            minWidth: 0,
            alignSelf: 'stretch',
            border: 0,
            padding: 0,
            outline: 'none',
            color: 'inherit',
            backgroundColor: 'transparent',
            ...style,
          }}
        />
      </div>
    </FieldFrame>
  );
}

export function ErrorText({ children, id }: { children?: string; id?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" style={{ ...text(type.body), margin: 0, color: c('error') }}>
      <span aria-hidden="true">⚠ </span>{children}
    </p>
  );
}

export function TextArea({ label, error, ...input }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: boolean }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: space[2], ...text(type.label) }}>
      {label}
      <textarea
        className="jk-input"
        aria-invalid={error || undefined}
        rows={4}
        {...input}
        style={{
          ...text(type.bodyLg),
          fontWeight: 400,
          boxSizing: 'border-box',
          borderRadius: radius.md,
          border: `1px solid ${error ? c('error') : c('interactiveBoundary')}`,
          padding: space[4],
          color: c('text'),
          backgroundColor: c('canvas'),
          resize: 'vertical',
        }}
      />
    </label>
  );
}
