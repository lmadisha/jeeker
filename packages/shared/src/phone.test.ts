import { expect, test } from 'vitest';

import { maskPhone } from './phone';

test('maskPhone keeps the calling code and the last four digits', () => {
  expect(maskPhone('+27821234567')).toBe('+27 ••• ••• 4567');
  expect(maskPhone('+14155552671')).toBe('+1 ••• ••• 2671');
  expect(maskPhone('test:worker')).toBe('••• ••• rker');
});
