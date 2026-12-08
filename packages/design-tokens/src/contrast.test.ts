import { expect, test } from 'vitest';

test('semantic colours meet the contrast thresholds in both themes', async () => {
  await expect(import('./contrast.check.ts')).resolves.toBeDefined();
});
