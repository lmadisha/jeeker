import { fontFamily, type } from '@jeeker/design-tokens';
import { expect, test } from 'vitest';

import { text } from './ui';

test('headline styles name the headline typeface, text styles name none', () => {
  for (const style of [type.hero, type.display, type.title1, type.title2, type.title3]) {
    expect(text(style).fontFamily).toBe(fontFamily.displayWeb);
  }
  for (const style of [type.bodyLg, type.body, type.label, type.button, type.caption]) {
    expect(text(style)).not.toHaveProperty('fontFamily');
  }
});
