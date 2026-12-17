import { light } from '@jeeker/design-tokens';
import en from '../../../../packages/i18n/src/en.json';

const entities: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => entities[character]!);
}

export function emailPublicUrl(value?: string) {
  const url = value ? URL.parse(value) : null;
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
}

export function emailLayout(copy: {
  subject: string;
  preheader: string;
  heading: string;
  body: string;
  cta: string;
}, publicUrl: string) {
  const { subject, preheader, heading, body, cta } = copy;
  const url = escapeHtml(publicUrl);
  const app = escapeHtml(en.appName);
  const button = cta && url
    ? `<p style="margin:24px 0 0"><a href="${url}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:${light.action};color:${light.onAction};text-decoration:none;font-weight:bold">${escapeHtml(cta)}</a></p>`
    : '';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;background:${light.surface};color:${light.text};font-family:Arial,sans-serif">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${light.surface}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:${light.canvas};border:1px solid ${light.border}">
<tr><td style="padding:28px 32px;font-size:16px;line-height:1.5">
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.2">${escapeHtml(heading)}</h1>
<p style="margin:0">${escapeHtml(body).replace(/\r?\n/g, '<br>')}</p>${button}
</td></tr>
<tr><td style="padding:16px 32px;border-top:1px solid ${light.border};color:${light.textSecondary};font-size:14px">
${app}${url ? `<br><a href="${url}" style="color:${light.link}">${url}</a>` : ''}
</td></tr></table>
</td></tr></table>
</body></html>`;
}
