import { cssColour, fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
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
document.documentElement.style.backgroundColor = cssColour('canvas');
document.body.style.margin = 'unset';

document.body.style.color = cssColour('text');
document.body.style.fontFamily = fontFamily.textWeb;
document.body.style.fontSize = `${type.bodyLg.fontSize / 16}rem`;
document.body.style.lineHeight = String(type.bodyLg.lineHeight / type.bodyLg.fontSize);

const variables = {
  canvas: cssColour('canvas'),
  surface: cssColour('surface'),
  text: cssColour('text'),
  secondary: cssColour('textSecondary'),
  border: cssColour('borderStrong'),
  boundary: cssColour('interactiveBoundary'),
  action: cssColour('action'),
  'action-hover': cssColour('actionHover'),
  'on-action': cssColour('onAction'),
  focus: cssColour('focus'),
  link: cssColour('link'),
  clear: cssColour('clear'),
  error: cssColour('error'),
  'content-max': `${size.contentMax}px`,
  'screen-margin': `${size.screenMargin}px`,
  'sign-in-max': `${size.contextColumn}px`,
  radius: `${radius.md}px`,
  gap: `${space[3]}px`,
  'panel-padding': `${space[6]}px`,
  'section-gap': `${space[8]}px`,
  control: `${size.touchMin}px`,
  'heading-font': fontFamily.displayWeb,
  'title-small': `${type.title3.fontSize / 16}rem`,
  title: `${type.title1.fontSize / 16}rem`,
  'title-line': String(type.title1.lineHeight / type.title1.fontSize),
  'title-weight': type.title1.fontWeight,
  'subtitle-weight': type.title3.fontWeight,
  'label-weight': type.label.fontWeight,
  'count-weight': type.display.fontWeight,
  'count-size': `${type.display.fontSize / 16}rem`,
  'count-line': String(type.display.lineHeight / type.display.fontSize),
};
for (const [name, value] of Object.entries(variables)) root.style.setProperty(`--${name}`, value);

createRoot(root).render(<><ConnectionNotice /><AdminApp /></>);
