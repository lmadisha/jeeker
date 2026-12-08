'use client';

import { dark, fontFamily, light, radius, size, space, type } from '@jeeker/design-tokens';
import type { CSSProperties, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';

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
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  quiet?: boolean;
  submit?: boolean;
}) {
  return (
    <button
      type={submit ? 'submit' : 'button'}
      className={quiet ? 'jk-btn' : 'jk-btn jk-btn-primary'}
      onClick={onClick}
      disabled={disabled}
      style={{
        ...text(type.button),
        minHeight: size.controlLg,
        borderRadius: radius.full,
        border: 'none',
        padding: `0 ${space[6]}px`,
        color: quiet ? (disabled ? c('textTertiary') : c('link')) : disabled ? c('textSecondary') : c('onAction'),
        backgroundColor: quiet ? 'transparent' : disabled ? c('surface') : c('action'),
      }}
    >
      {label}
    </button>
  );
}

export function Field({ label, error, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: boolean }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: space[2], ...text(type.label) }}>
      {label}
      <input
        className="jk-input"
        aria-invalid={error || undefined}
        {...input}
        style={{
          ...text(type.bodyLg),
          fontWeight: 400,
          minHeight: size.controlLg,
          boxSizing: 'border-box',
          borderRadius: radius.md,
          border: `1px solid ${error ? c('error') : c('interactiveBoundary')}`,
          padding: `0 ${space[4]}px`,
          color: c('text'),
          backgroundColor: c('canvas'),
        }}
      />
    </label>
  );
}

export function ErrorText({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <p role="alert" style={{ ...text(type.body), margin: 0, color: c('error') }}>
      {children}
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
