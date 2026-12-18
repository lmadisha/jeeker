import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { emailExamples } from './examples';
import { escapeHtml } from './layout';

async function preview() {
  const directory = resolve('.email-preview');
  await mkdir(directory, { recursive: true });
  const messages = Object.entries(emailExamples(process.env.APP_PUBLIC_URL || 'https://jeeker.example.net'));
  await Promise.all(messages.map(([kind, { html }]) => writeFile(resolve(directory, `${kind}.html`), html)));
  const links = messages.map(([kind, { subject }]) =>
    `<li><a href="${escapeHtml(kind)}.html">${escapeHtml(subject)}</a></li>`).join('\n');
  await writeFile(resolve(directory, 'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Email previews</title><h1>Email previews</h1><ul>${links}</ul></html>\n`);
  console.log(`Wrote ${messages.length} templates and index.html to ${directory}`);
}

void preview().catch(() => {
  console.error('Could not write email previews.');
  process.exitCode = 1;
});
