'use client';

import { cssColour as c } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { accountStep, currentItem, firstScreen, hasMenu, hasTabs, needsAccount, navItems, type NavItem } from '@jeeker/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import Icon from './Icon';
import { useMe } from './me';
import { useSession } from './session';

const t = en.nav;

/** The menu around signed-in pages, and the guard that sends a page without its account to `/`. */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { token } = useSession();
  const { me, side, unread } = useMe();
  const step = me && accountStep(me);
  const away = needsAccount(pathname) && (token === null || !!step);
  const menu = !step && hasMenu(pathname) ? side : undefined;
  const tabs = !!menu && hasTabs(pathname);

  useEffect(() => {
    if (away) router.replace('/');
  }, [away, router]);

  const wide = menu && currentItem(pathname, menu);
  const phone = menu && currentItem(pathname, menu, true);
  const other = menu === 'client' ? 'worker' : 'client';

  function item({ href, text, tabText, icon }: NavItem, marked: boolean, className?: string) {
    const count = href === '/notifications' ? unread : 0;
    return (
      <li key={`${href} ${className}`} className={className}>
        <Link href={href} className="jk-nav-row jk-nav-item"
          aria-current={marked ? (pathname === href ? 'page' : 'true') : undefined}
          aria-label={count ? en.notifications.bellUnread.replace('{count}', String(count)) : undefined}>
          <Icon name={icon} filled={marked} />
          <span className="jk-nav-name">
            {tabText ? <><span className="jk-narrow">{t[tabText]}</span><span className="jk-wide">{t[text]}</span></> : t[text]}
          </span>
          {count > 0 && <span className="jk-nav-count">{count > 99 ? '99+' : count}</span>}
        </Link>
      </li>
    );
  }

  return (
    <div className={`jk-shell${menu ? ' jk-shell-menu' : ''}${tabs ? ' jk-tabs' : ''}`}>
      {menu && <>
        <a href="#content" className="jk-skip">{t.skip}</a>
        <header className="jk-menu">
          <Link href="/" className="jk-nav-home jk-wide">
            <svg width="28" height="28" viewBox="0 0 120 120" aria-hidden="true">
              <rect width="120" height="120" rx="30" fill={c('action')} />
              <rect x="36" y="20" width="46" height="62" rx="11" fill={c('onAction')} />
              <circle cx="59" cy="38" r="6" fill={c('action')} />
              <circle cx="74" cy="78" r="14" fill="none" stroke={c('onAction')} strokeWidth="7" />
              <path d="M85 89l12 12" stroke={c('onAction')} strokeWidth="8" strokeLinecap="round" />
            </svg>
            <span className="jk-nav-word">{en.appName}</span>
          </Link>
          <nav aria-label={t.label}>
            <ul className="jk-nav-list">
              {navItems[menu].map((entry) => {
                if (!entry.tab) return item(entry, entry.href === wide, 'jk-wide');
                // Earnings has no tab: the phone marks Profile there, the wider menu does not.
                if (tabs && entry.href === phone && phone !== wide) {
                  return [item(entry, true, 'jk-narrow'), item(entry, false, 'jk-wide')];
                }
                return item(entry, entry.href === wide);
              })}
            </ul>
          </nav>
          {menu === 'client' && pathname !== '/post-job' && (
            <Link href="/post-job" className="jk-btn jk-nav-post jk-wide">
              <Icon name="add" />
              <span className="jk-nav-name">{en.signIn.postJob}</span>
            </Link>
          )}
          {me && (
            <div className="jk-nav-foot jk-wide">
              <div className="jk-nav-person">
                <span className="jk-nav-initial" aria-hidden="true">{me.first_name?.charAt(0).toUpperCase()}</span>
                <span className="jk-nav-who">
                  <span className="jk-nav-first">{me.first_name}</span>
                  <span className="jk-nav-side">{t[menu]}</span>
                </span>
              </div>
              {me.types.length > 1 && (
                <Link href={firstScreen(other)} className="jk-nav-row jk-nav-switch">
                  {other === 'client' ? t.toClient : t.toWorker}
                </Link>
              )}
            </div>
          )}
        </header>
      </>}
      <div id="content" tabIndex={-1} className="jk-content">{children}</div>
    </div>
  );
}
