import { expect, test } from 'vitest';

import * as shared from '@jeeker/shared';

test('resolves the shared workspace entry', () => {
  expect(shared).toBeDefined();
});
