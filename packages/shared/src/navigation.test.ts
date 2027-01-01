import { describe, expect, test } from 'vitest';

import {
  accountStep,
  canVerifyId,
  currentItem,
  firstScreen,
  hasMenu,
  hasTabs,
  menuSide,
  navItems,
  needsAccount,
} from '.';

describe('menuSide', () => {
  test('is the remembered side until the account is loaded', () => {
    expect(menuSide('/jobs', undefined, 'worker')).toBe('worker');
    expect(menuSide('/jobs', undefined, undefined)).toBeUndefined();
  });

  test('a shared page takes the side the person has', () => {
    expect(menuSide('/bookings', ['worker'], undefined)).toBe('worker');
    expect(menuSide('/chats/9', ['client', 'worker'], 'client')).toBe('client');
    expect(menuSide('/chats/9', ['client', 'worker'], undefined)).toBe('worker');
    expect(menuSide('/chats', ['client'], undefined)).toBe('client');
  });

  test('a page of one side brings up that side', () => {
    expect(menuSide('/jobs/5/applicants', ['client', 'worker'], 'worker')).toBe('client');
    expect(menuSide('/offerings/3', ['client', 'worker'], 'client')).toBe('worker');
  });

  test('a side the person does not have never shows', () => {
    expect(menuSide('/for-you', ['client'], undefined)).toBe('client');
    expect(menuSide('/bookings', ['client'], 'worker')).toBe('client');
    expect(menuSide('/bookings', [], 'worker')).toBeUndefined();
  });

  test('compares whole path segments', () => {
    expect(menuSide('/jobsheet', ['client', 'worker'], 'worker')).toBe('worker');
  });
});

describe('currentItem', () => {
  test('marks the item the page belongs to', () => {
    expect(currentItem('/jobs/5', 'client')).toBe('/jobs');
    expect(currentItem('/post-job', 'client')).toBe('/jobs');
    expect(currentItem('/workers/7', 'client')).toBe('/jobs');
    expect(currentItem('/settings', 'worker')).toBe('/profile');
    expect(currentItem('/applications', 'worker')).toBe('/profile');
    expect(currentItem('/offerings/3', 'worker')).toBe('/profile');
    expect(currentItem('/payout-account', 'worker')).toBe('/earnings');
    expect(currentItem('/report', 'worker')).toBeUndefined();
  });

  test('earnings is its own item, except on a phone', () => {
    expect(currentItem('/earnings', 'worker')).toBe('/earnings');
    expect(currentItem('/earnings', 'worker', true)).toBe('/profile');
    expect(currentItem('/payout-account', 'worker', true)).toBe('/profile');
  });

  test('marks nothing that the menu does not show', () => {
    expect(currentItem('/payments', 'worker')).toBeUndefined();
    expect(currentItem('/notifications', 'worker', true)).toBeUndefined();
    expect(currentItem('/notifications', 'worker')).toBe('/notifications');
  });
});

test('phone tabs show on the tab screens and on earnings', () => {
  for (const path of ['/jobs', '/for-you', '/browse', '/bookings', '/chats', '/payments', '/profile', '/earnings']) {
    expect(hasTabs(path), path).toBe(true);
  }
  for (const path of ['/jobs/5', '/settings', '/payments/7', '/notifications']) {
    expect(hasTabs(path), path).toBe(false);
  }
});

test('accountStep checks the account in order', () => {
  const me = { suspended: true, types: [], details_complete: false, email: null };
  expect(accountStep(me)).toBe('suspended');
  expect(accountStep({ ...me, suspended: false })).toBe('/choose-role');
  expect(accountStep({ ...me, suspended: false, types: ['worker'] })).toBe('/basic-details');
  expect(accountStep({ suspended: false, types: ['worker'], details_complete: true, email: null })).toBe('/email');
  expect(accountStep({ suspended: false, types: ['worker'], details_complete: true, email: 'a@b.test' })).toBeUndefined();
});

test('the sign-in, sign-up, ID check and payment waiting pages have no menu', () => {
  for (const path of [
    '/',
    '/phone',
    '/pin',
    '/sign-in-email',
    '/oauth-return',
    '/choose-role',
    '/basic-details',
    '/email',
    '/add-phone',
    '/verify-id',
    '/bookings/5/payment',
  ]) {
    expect(hasMenu(path), path).toBe(false);
  }
  expect(hasMenu('/bookings/5')).toBe(true);
});

test('needsAccount', () => {
  expect(needsAccount('/profile')).toBe(true);
  expect(needsAccount('/verify-id')).toBe(true);
  expect(needsAccount('/bookings/5/payment')).toBe(true);
  expect(hasMenu('/help')).toBe(true);
  expect(needsAccount('/help')).toBe(false);
  expect(needsAccount('/phone')).toBe(false);
});

test('each side has five phone tabs, and every item an icon and a text', () => {
  for (const side of ['client', 'worker'] as const) {
    expect(navItems[side].filter((item) => item.tab)).toHaveLength(5);
    for (const item of navItems[side]) {
      expect(item.icon).toBeTruthy();
      expect(item.text).toBeTruthy();
    }
    expect(navItems[side][0]?.href).toBe(firstScreen(side));
  }
  expect(firstScreen('client')).toBe('/jobs');
  expect(firstScreen('worker')).toBe('/for-you');
});

test('canVerifyId offers the check to a level 1 account that may take it', () => {
  const permissions = { 'account.verify_id': 'own' } as const;
  expect(canVerifyId({ level: 1, permissions })).toBe(true);
  expect(canVerifyId({ level: 2, permissions })).toBe(false);
  expect(canVerifyId({ level: 1, permissions: {} })).toBe(false);
  expect(canVerifyId(undefined)).toBe(false);
});
