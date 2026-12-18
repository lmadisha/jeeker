import en from '../../../../packages/i18n/src/en.json';
import { expect, test } from 'vitest';

import { emailExamples } from './examples';
import { renderEmail } from './templates';

const publicUrl = 'https://jeeker.example.net/?a=1&b=2';

test('each translated kind renders HTML and plain text', () => {
  const examples = emailExamples(publicUrl);
  expect(Object.keys(examples)).toEqual(Object.keys(en.emails).filter((key) => key !== 'outcomes'));
  expect(Object.keys(examples)).toHaveLength(15);
  for (const { subject, html, text } of Object.values(examples)) {
    expect(subject).toBeTruthy();
    expect(html).toContain('<table');
    expect(html).toContain('a=1&amp;b=2');
    expect(text).toContain(publicUrl);
    expect(subject + html + text).not.toMatch(/\{\w+\}/);
  }
});

test('escapes user-supplied content in HTML and accepts only web URLs', () => {
  const { html, text } = renderEmail('hired', {
    jobTitle: '<script>"x" & y</script>',
    publicUrl: 'javascript:alert(1)',
  });
  expect(html).toContain('&lt;script&gt;&quot;x&quot; &amp; y&lt;/script&gt;');
  expect(html).not.toContain('<script>');
  expect(html).not.toContain('javascript:');
  expect(text).toContain('<script>');
});

test('formats amounts from cents using the specified currency', () => {
  const inputs = { jobTitle: 'Fixture job', cents: 125_050, publicUrl };
  expect(renderEmail('payment_received', { ...inputs, currency: 'ZAR' }).text).toContain('R1,250.50');
  expect(renderEmail('refund_issued', { ...inputs, currency: 'USD' }).text).toContain('USD 1,250.50');
});
