import { dark, fontFamily, light, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { createRoot } from 'react-dom/client';

import { ConnectionNotice } from './ScreenState';
import { AdminApp } from './AdminApp';
import './admin.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing root element');
}

document.title = en.admin.title;
document.documentElement.style.colorScheme = 'light dark';
document.documentElement.style.backgroundColor = `light-dark(${light.canvas}, ${dark.canvas})`;
document.body.style.margin = 'unset';

const theme = (key: keyof typeof light) => `light-dark(${light[key]}, ${dark[key]})`;
document.body.style.color = theme('text');
document.body.style.fontFamily = fontFamily.textWeb;
document.body.style.fontSize = `${type.bodyLg.fontSize}px`;
document.body.style.lineHeight = `${type.bodyLg.lineHeight}px`;

const variables = {
  canvas: theme('canvas'),
  surface: theme('surface'),
  text: theme('text'),
  secondary: theme('textSecondary'),
  border: theme('borderStrong'),
  boundary: theme('interactiveBoundary'),
  action: theme('action'),
  'action-hover': theme('actionHover'),
  'on-action': theme('onAction'),
  focus: theme('focus'),
  error: theme('error'),
  'content-max': `${size.contentMax}px`,
  'screen-margin': `${size.screenMargin}px`,
  'sign-in-max': `${size.contextColumn}px`,
  radius: `${radius.md}px`,
  gap: `${space[3]}px`,
  'panel-padding': `${space[6]}px`,
  'section-gap': `${space[8]}px`,
  control: `${size.controlMd}px`,
  'heading-font': fontFamily.displayWeb,
  'title-small': `${type.title3.fontSize}px`,
  title: `${type.title1.fontSize}px`,
  'title-line': `${type.title1.lineHeight}px`,
  'label-weight': type.label.fontWeight,
  'count-weight': type.display.fontWeight,
  'count-size': `${type.display.fontSize}px`,
  'count-line': `${type.display.lineHeight}px`,
};
for (const [name, value] of Object.entries(variables)) root.style.setProperty(`--${name}`, value);

createRoot(root).render(<><ConnectionNotice /><AdminApp /></>);
