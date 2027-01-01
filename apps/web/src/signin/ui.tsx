'use client';

import { blocksOfflineAction, type OfflineAction } from '@jeeker/api-client';
import { cssColour as c, fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useEffect, useId, useRef, type CSSProperties, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';

import { useOffline } from '../connectivity';

export { c };
export const text = (t: (typeof type)[keyof typeof type]): CSSProperties => ({
  ...(t.fontFamily && { fontFamily: fontFamily.displayWeb }),
  fontSize: `${t.fontSize / 16}rem`,
  lineHeight: t.lineHeight / t.fontSize,
  fontWeight: Number(t.fontWeight),
  letterSpacing: `${t.letterSpacing / t.fontSize}em`,
});

/**
 * `action` is the page's one main button: it stays in view, in a bar at the bottom or in the right-hand column
 * under `summary` (app-shell.css).
 */
export function Screen({ children, action, summary }: { children: ReactNode; action?: ReactNode; summary?: ReactNode }) {
  const bar = !!(action || summary);
  return (
    <main
      className={bar ? 'jk-screen-action' : undefined}
      onSubmitCapture={(event) => {
        const form = event.target;
        if (form instanceof HTMLFormElement && form.querySelector('[data-offline-submit]')) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      style={bar ? undefined : {
        // The menu frame sets these two, so that its pages start at the top.
        minHeight: 'var(--jk-page-min-height, 100dvh)',
        boxSizing: 'border-box',
        padding: size.screenMargin,
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <div className={bar ? 'jk-screen-body' : undefined} style={{ width: '100%', maxWidth: bar ? size.formMax + 2 * size.screenMargin : size.formMax, display: 'flex', flexDirection: 'column', gap: space[4], justifyContent: 'var(--jk-page-align, center)', minWidth: 0, overflowWrap: 'anywhere' }}>
        {children}
      </div>
      {bar && (
        <div className={action ? 'jk-action' : 'jk-action jk-action-summary-only'}>
          {summary && <div className="jk-action-summary">{summary}</div>}
          {action && <div className="jk-action-button">{action}</div>}
        </div>
      )}
    </main>
  );
}

/** `focus`: for a step that takes the place of another one on the same page, because the pressed button is gone. */
export function Title({ children, focus = false }: { children: string; focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) heading.current?.focus(); }, [focus]);
  return <h1 ref={heading} tabIndex={focus ? -1 : undefined}
    style={{ ...text(type.title1), fontFamily: fontFamily.displayWeb, margin: 0 }}>{children}</h1>;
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
  action,
  destructive,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  quiet?: boolean;
  submit?: boolean;
  compact?: boolean;
  accessibleLabel?: string;
  action?: OfflineAction;
  destructive?: boolean;
}) {
  const reasonId = useId();
  const blocked = blocksOfflineAction(useOffline(), action);
  const inactive = disabled || blocked;
  const button = (
    <button
      type={submit ? 'submit' : 'button'}
      className={compact ? 'jk-btn jk-btn-secondary' : quiet || destructive ? 'jk-btn' : 'jk-btn jk-btn-primary'}
      aria-label={accessibleLabel}
      onClick={onClick}
      aria-disabled={blocked || undefined}
      aria-describedby={blocked ? reasonId : undefined}
      data-offline-submit={blocked && submit ? '' : undefined}
      disabled={inactive}
      style={{
        ...text(type.button),
        minHeight: compact ? size.touchMin : size.controlLg,
        borderRadius: radius.full,
        border: compact ? `1px solid ${c('interactiveBoundary')}` : 'none',
        minWidth: size.touchMin,
        '--jk-secondary-hover': c('surface'),
        padding: `${space[2]}px ${compact ? space[2] : space[6]}px`,
        overflowWrap: 'anywhere',
        color: compact ? c(inactive ? 'textSecondary' : 'text') : quiet ? (inactive ? c('textSecondary') : c('link')) : inactive ? c('textSecondary') : c('onAction'),
        backgroundColor: compact ? inactive ? c('surface') : c('clear') : quiet ? c('clear') : inactive ? c('surface') : c(destructive ? 'errorFill' : 'action'),
      } as CSSProperties}
    >
      {label}
    </button>
  );
  return blocked ? <>
    {button}
    <span id={reasonId} style={{ ...text(type.caption), color: c('textSecondary') }}>{en.screenState.offlineWrite}</span>
  </> : button;
}

export function FieldFrame({ id, label, hint, error, children }: {
  id: string;
  /** Without one, the control names itself. */
  label?: string;
  hint?: string;
  error?: boolean | string;
  children: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
      {label && <label id={`${id}-label`} htmlFor={id} style={{ ...text(type.label), color: c('text') }}>{label}</label>}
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
    minHeight: size.controlLg,
    boxSizing: 'border-box',
    borderRadius: radius.md,
    border: `${error ? 2 : 1}px solid ${error ? c('error') : c('interactiveBoundary')}`,
    padding: `${space[2]}px ${space[4]}px`,
    color: c('text'),
    backgroundColor: disabled ? c('surface') : c('clear'),
  };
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
            width: '100%',
            border: 0,
            padding: 0,
            outline: 'none',
            color: 'inherit',
            backgroundColor: c('clear'),
            ...style,
          }}
        />
      </div>
    </FieldFrame>
  );
}

/** `reveal`: when this turns true, or the text changes while it is, the line scrolls into view. The focus stays. */
export function ErrorText({ children, id, reveal }: { children?: string; id?: string; reveal?: boolean }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (reveal) line.current?.scrollIntoView({ block: 'nearest' });
  }, [reveal, children]);
  if (!children) return null;
  return (
    <p ref={line} id={id} role="alert" style={{ ...text(type.body), margin: 0, color: c('error') }}>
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
