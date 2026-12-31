// @vitest-environment jsdom

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { en } from '@jeeker/i18n';
import { emptyOpenJobsFilterDraft, type JobApplicant, type OpenJobDetail } from '@jeeker/shared';
import { getRoles, within } from '@testing-library/dom';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { expect, test, vi } from 'vitest';

import { ApplicantsView } from './Applicants';
import { ApplyToJobView } from './ApplyToJob';
import { BrowseJobDetailView } from './BrowseJobDetail';
import { BrowseJobsView } from './BrowseJobs';
import { ConfirmHire } from './ConfirmHire';
import { ForYouView } from './ForYou';
import { PostJobForm, PriceStep } from './PostJob';
import Phone from './signin/Phone';
import Pin from './signin/Pin';

vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
vi.mock('./session', () => ({ useSession: () => ({ phone: '+27000000001', resendWait: 0 }) }));

const noop = () => {};
const job: OpenJobDetail = {
  id: 'job', title: 'Set out tables', category_id: 'event', category_name: 'Event setup',
  description: 'Twenty tables', starts_at: '2026-12-20T12:00:00Z', price_cents: 25000,
  currency: 'ZAR', workers_needed: 2, urgent: true, distance_m: 400, area: null,
  client_rating: null, applied: false, requirements: [],
  my_offering: { rate_cents: 10000, currency: 'ZAR', jobs_completed: 4, rating_avg: null },
};
const applicant: JobApplicant = {
  application_id: 'application', status: 'pending', shortlisted: false, note: null,
  applied_at: '2026-12-09T09:00:00Z',
  worker: { id: 'worker', first_name: 'Lebo', id_verified: true, photo_url: null },
  offering: { rate_cents: 10000, currency: 'ZAR', jobs_completed: 4, rating_avg: null },
  reason: { source: 'rules', code: 'new_worker', params: {} },
};

const views: Record<string, ReactElement> = {
  phone: <Phone />,
  pin: <Pin />,
  browse: <BrowseJobsView
    state={{ kind: 'ready', page: { jobs: [job], next_cursor: null } }}
    query="" onQuery={noop} onSearch={noop} onRetry={noop} onMore={noop}
    filterPanel={{ draft: emptyOpenJobsFilterDraft, categories: [], onChange: noop, onApply: noop,
      onClear: noop, onRetryCategories: noop }} onToggleFilters={noop}
  />,
  forYou: <ForYouView state={{ kind: 'ready', jobs: [{ ...job, reason: { source: 'rules', code: 'near_you', params: { distance_m: 400 } } }] }} onRetry={noop} />,
  detail: <BrowseJobDetailView state={{ kind: 'ready', job }} />,
  apply: <ApplyToJobView id={job.id} state={{ kind: 'ready', job, firstName: 'Lebo' }} note="" />,
  post: <PostJobForm client={{ baseUrl: '', getToken: () => 'fixture' }} onDone={noop} />,
  price: <PriceStep price="250" workers="2" limit="" onPrice={noop} onWorkers={noop} onLimit={noop} />,
  review: <ApplicantsView id={job.id} result={[applicant]} onShortlist={noop} />,
  shortlist: <ApplicantsView id={job.id} result={[{ ...applicant, shortlisted: true }]} shortlist onShortlist={noop} />,
  hire: <ConfirmHire title={null} back={null} preview={{ ...job, worker: applicant.worker }}
    onHire={async () => ({ checkout_url: '/checkout' })} onCheckout={noop} />,
};

test.each(Object.entries(views))('%s gives every exposed control an accessible name', (_, view) => {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(view);
  // Names from aria-labelledby are looked up in the document.
  document.body.replaceChildren(container);
  const roles = getRoles(container);
  const queries = within(container);
  const controls = ['button', 'link', 'textbox', 'searchbox', 'combobox', 'spinbutton', 'radio', 'checkbox'];
  expect(controls.flatMap((role) => roles[role] ?? []).length).toBeGreaterThan(0);
  for (const role of controls) {
    const named = queries.queryAllByRole(role, { name: /\S/ });
    for (const control of roles[role] ?? []) expect(named, control.outerHTML).toContain(control);
  }
});

test('the apply screen gives its draft-note text room to wrap', () => {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(views.apply!);
  const button = within(container).getByRole('button', { name: en.browseJobs.draftNote });
  expect(button.style.width).toBe('');
});

function hasReadableText(node: ts.Node): boolean {
  if (ts.isJsxElement(node)) {
    const opening = node.openingElement;
    if (opening.attributes.properties.some((attribute) =>
      ts.isJsxAttribute(attribute) && attribute.name.getText() === 'accessible'
        && attribute.initializer?.getText() === '{false}')) return false;
    if (opening.tagName.getText() === 'Text') {
      return node.children.some((child) => child.getText().trim() !== '');
    }
  }
  return ts.forEachChild(node, (child) => hasReadableText(child) || undefined) ?? false;
}

test('mobile pressables expose a role and a label or readable text', () => {
  const problems: string[] = [];
  for (const dir of ['apps/mobile/src', 'apps/mobile/app']) {
    for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!name.endsWith('.tsx')) continue;
      const path = join(dir, name);
      const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
          && ['Pressable', 'TouchableOpacity'].includes(node.tagName.getText(source))) {
          const props = node.attributes.properties.filter(ts.isJsxAttribute);
          const prop = (key: string) => props.find((attribute) => attribute.name.getText(source) === key);
          const hidden = prop('accessible')?.initializer?.getText(source) === '{false}'
            && prop('importantForAccessibility')?.initializer?.getText(source) === '"no"';
          const hasText = ts.isJsxElement(node.parent) && node.parent.children.some(hasReadableText);
          if (!hidden && (!prop('accessibilityRole') || (!prop('accessibilityLabel') && !hasText))) {
            const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
            problems.push(`${path}:${line}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
  }
  expect(problems).toEqual([]);
});

test('no web screen opens a browser picker or menu', () => {
  const problems: string[] = [];
  for (const dir of ['apps/web/app', 'apps/web/src']) {
    for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!name.endsWith('.tsx') || name.endsWith('.test.tsx')) continue;
      const path = join(dir, name);
      const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText(source);
          const inputType = node.attributes.properties.filter(ts.isJsxAttribute)
            .find((attribute) => attribute.name.getText(source) === 'type')?.initializer?.getText(source) ?? '';
          if (tag === 'select' || tag === 'datalist' || ((tag === 'input' || tag === 'Field')
            && /["'](date|datetime-local|time|month|week|color)["']/.test(inputType))) {
            problems.push(`${path}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
  }
  expect(problems).toEqual([]);
});
