// The menu rules of both apps. No platform code here.
import type { MeResponse, UserType } from './permissions';

export type NavIcon = 'myJobs' | 'forYou' | 'browse' | 'bookings' | 'chats' | 'notifications' | 'card' | 'profile';
export type NavText =
  | 'myJobs'
  | 'forYou'
  | 'browse'
  | 'browseJobs'
  | 'bookings'
  | 'chats'
  | 'notifications'
  | 'payments'
  | 'earnings'
  | 'profile';

export interface NavItem {
  href: string;
  text: NavText;
  /** A shorter text for the phone tab. */
  tabText?: NavText;
  icon: NavIcon;
  /** Also a tab on a phone. */
  tab?: true;
}

const bookings: NavItem = { href: '/bookings', text: 'bookings', icon: 'bookings', tab: true };
const chats: NavItem = { href: '/chats', text: 'chats', icon: 'chats', tab: true };
const notifications: NavItem = { href: '/notifications', text: 'notifications', icon: 'notifications' };
const profile: NavItem = { href: '/profile', text: 'profile', icon: 'profile', tab: true };

/** The items of the rail and the sidebar, in order. Those with `tab` are the phone tabs. The first one is the first screen. */
export const navItems: Record<UserType, readonly NavItem[]> = {
  client: [
    { href: '/jobs', text: 'myJobs', icon: 'myJobs', tab: true },
    bookings,
    chats,
    notifications,
    { href: '/payments', text: 'payments', icon: 'card', tab: true },
    profile,
  ],
  worker: [
    { href: '/for-you', text: 'forYou', icon: 'forYou', tab: true },
    { href: '/browse', text: 'browseJobs', tabText: 'browse', icon: 'browse', tab: true },
    bookings,
    chats,
    notifications,
    { href: '/earnings', text: 'earnings', icon: 'card' },
    profile,
  ],
};

export function firstScreen(side: UserType): string {
  return side === 'client' ? '/jobs' : '/for-you';
}

const sidePages: Record<UserType, readonly string[]> = {
  client: ['/jobs', '/post-job', '/payments'],
  worker: ['/for-you', '/browse', '/applications', '/earnings', '/offerings', '/certificates', '/payout-account'],
};

/** Pages with an address of their own, and the item they belong to. */
const parents: Record<string, string> = {
  '/settings': '/profile',
  '/help': '/profile',
  '/applications': '/profile',
  '/offerings': '/profile',
  '/certificates': '/profile',
  '/account': '/profile',
  '/payout-account': '/earnings',
  '/post-job': '/jobs',
  '/workers': '/jobs',
};

const noMenu = [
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
];

const paymentWaiting = /^\/bookings\/[^/]+\/payment$/;

/** `/jobs/5/applicants` -> `/jobs`. */
function section(path: string): string {
  return `/${path.split('/')[1]}`;
}

export function hasMenu(path: string): boolean {
  return !noMenu.includes(path) && !paymentWaiting.test(path);
}

export function hasTabs(path: string): boolean {
  return path === '/earnings' || Object.values(navItems).some((items) => items.some((i) => i.tab && i.href === path));
}

export function needsAccount(path: string): boolean {
  if (path === '/verify-id' || paymentWaiting.test(path)) return true;
  return hasMenu(path) && path !== '/help';
}

export function menuSide(
  path: string,
  types: readonly UserType[] | undefined,
  remembered: UserType | undefined,
): UserType | undefined {
  if (!types) return remembered;
  const page = section(path);
  const owner = (['client', 'worker'] as const).find((side) => sidePages[side].includes(page));
  return [owner, remembered, 'worker' as const, 'client' as const].find((side) => side && types.includes(side));
}

/** The href of the item to mark. */
export function currentItem(path: string, side: UserType, phone?: boolean): string | undefined {
  let href = parents[section(path)] ?? section(path);
  if (phone && href === '/earnings') href = '/profile';
  return navItems[side].find((item) => item.href === href && (!phone || item.tab))?.href;
}

export function accountStep(
  me: Pick<MeResponse, 'suspended' | 'types' | 'details_complete' | 'email'>,
): 'suspended' | '/choose-role' | '/basic-details' | '/email' | undefined {
  if (me.suspended) return 'suspended';
  if (me.types.length === 0) return '/choose-role';
  if (!me.details_complete) return '/basic-details';
  if (me.email === null) return '/email';
  return undefined;
}
