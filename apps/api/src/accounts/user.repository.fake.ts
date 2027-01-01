import { randomUUID } from 'node:crypto';

import type { SettingsPatch, UserType } from '@jeeker/shared';

import type { ErasureResult, ErasureTask, UserAccount, UserDetails, UserRepository } from './user.repository';

/** Fake for tests and local development. Never imported by the production entry. */
export class InMemoryUserRepository implements UserRepository {
  /** Full details are kept here so tests can check what was saved. */
  readonly details = new Map<string, UserDetails>();
  private readonly settings = new Map<string, SettingsPatch>();
  private readonly usersByPhone = new Map<string, UserAccount>();
  /** By digest. `provider` is who opened it: null for a code. */
  private readonly sessions = new Map<string, { id: string; openedAt: number; provider: 'google' | null }>();
  private readonly identities = new Map<string, { id: string; addedAt: number }>();
  private readonly erasures = new Map<string, { request: string; task: ErasureTask; finished: boolean }>();
  /** The clock of the database, for the ages that decide what a session and an answer of Google may do. */
  now: () => number = Date.now;

  constructor(readonly users: UserAccount[]) {}

  async findById(id: string) {
    return this.users.find((user) => user.id === id) ?? null;
  }

  async readEmail(id: string) {
    const user = await this.findById(id);
    return {
      email: user?.email ?? null, emailVerified: user?.emailVerified ?? false, pendingEmail: user?.pendingEmail ?? null,
      socialProviders: [...this.identities.values()].some((identity) => identity.id === id) ? ['google' as const] : [],
    };
  }

  async saveEmail(id: string, email: string, send: () => Promise<void>) {
    if (!this.users.some((account) => account.id === id)) return false;
    await send();
    const user = this.users.find((account) => account.id === id);
    if (!user) return false;
    if (user.emailVerified) user.pendingEmail = user.email === email ? null : email;
    else user.email = email;
    return true;
  }

  async confirmEmail(id: string, email: string) {
    const user = this.users.find((account) => account.id === id && (account.pendingEmail ?? account.email) === email);
    if (!user || user.suspended) return 'stale' as const;
    if (this.users.some((account) => account.id !== id && account.email === email && account.emailVerified)) {
      return 'taken' as const;
    }
    user.email = email;
    user.pendingEmail = null;
    user.emailVerified = true;
    return 'verified' as const;
  }

  async updateTypes(id: string, types: UserType[]) {
    const user = this.users.find((user) => user.id === id) ?? null;
    if (user) user.types = [...types];
    return user;
  }

  async updateDetails(id: string, details: UserDetails, settings?: SettingsPatch) {
    const user = this.users.find((user) => user.id === id);
    if (!user || (details.dateOfBirth === undefined && !user.detailsComplete)) return null;
    const saved = this.details.get(id);
    if (details.dateOfBirth !== undefined && saved?.dateOfBirth !== undefined && saved.dateOfBirth !== details.dateOfBirth) {
      return 'dob_locked' as const;
    }
    this.details.set(id, { ...details, dateOfBirth: details.dateOfBirth ?? saved?.dateOfBirth });
    user.detailsComplete = true;
    user.firstName = details.firstName;
    user.surname = details.surname;
    return settings ? { ...user, settings: await this.updateSettings(id, settings) } : user;
  }

  async readSettings(id: string) {
    return this.settings.get(id) ?? {};
  }

  async updateSettings(id: string, patch: SettingsPatch) {
    const saved = this.settings.get(id);
    const settings = { ...saved, ...patch, notifications: { ...saved?.notifications, ...patch.notifications } };
    if (this.users.some((user) => user.id === id)) this.settings.set(id, settings);
    return settings;
  }

  async updatePhotoPath(id: string, path: string, store?: () => Promise<void>) {
    const user = this.users.find((user) => user.id === id);
    if (!user) return false;
    await store?.();
    if (!this.users.includes(user)) return false;
    user.photoPath = path;
    return true;
  }

  private userByPhone(phone: string) {
    // Ready-made fake auth tokens can identify a seeded account by its fixture ID.
    return this.usersByPhone.get(phone) ?? this.users.find((user) => user.phone === phone || user.id === phone) ?? null;
  }

  async findOrCreateByPhone(phone: string) {
    let user = this.userByPhone(phone);
    if (!user) {
      user = { id: randomUUID(), phone, emailVerified: false, types: [], idVerified: false, hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: false };
      this.usersByPhone.set(phone, user);
      this.users.push(user);
    }
    return user;
  }

  async findOrCreateByEmail(email: string) {
    const existing = this.users.find((user) => user.email === email && user.emailVerified);
    if (existing) return existing;
    const user: UserAccount = {
      id: randomUUID(), phone: null, email, emailVerified: true, types: [], idVerified: false,
      hasPayoutAccount: false, adminLevel: null, suspended: false, detailsComplete: false,
    };
    this.users.push(user);
    return user;
  }

  async findBySocial(provider: 'google', subject: string) {
    const id = this.identities.get(`${provider}:${subject}`)?.id;
    const user = this.users.find((user) => user.id === id);
    return user && !user.adminLevel ? { id: user.id } : null;
  }

  async addSocial(session: string, provider: 'google', subject: string, issuedAt: number) {
    const user = await this.findBySession(session);
    const open = this.sessions.get(session);
    // As in the database: a code opened the session in the last 15 minutes, and not before Google's answer.
    if (!user || user.adminLevel || user.suspended || !open || open.provider || open.openedAt <= this.now() - 15 * 60_000 || open.openedAt < issuedAt) return false;
    const key = `${provider}:${subject}`;
    const owner = this.identities.get(key);
    if (owner) return owner.id === user.id;
    for (const [other, { id }] of this.identities) if (id === user.id && other.startsWith(`${provider}:`)) return false;
    this.identities.set(key, { id: user.id, addedAt: this.now() });
    return true;
  }

  async removeSocial(id: string, session: string, provider: 'google') {
    const found = [...this.identities].find(([key, identity]) => identity.id === id && key.startsWith(`${provider}:`));
    if (!found) return;
    this.identities.delete(found[0]);
    for (const [digest, open] of this.sessions) {
      if (open.id !== id) continue;
      if (open.provider === provider && digest !== session) this.sessions.delete(digest);
      else open.openedAt = -Infinity;
    }
  }

  async confirmPhone(id: string, phone: string) {
    const user = await this.findById(id);
    if (!user || user.suspended || (user.phone != null && user.phone !== phone)) return 'stale' as const;
    const existing = this.userByPhone(phone);
    if (existing && existing.id !== id) return 'taken' as const;
    user.phone = phone;
    this.usersByPhone.set(phone, user);
    return 'verified' as const;
  }

  async createSession(id: string, digest: string) {
    if (!this.users.some((user) => user.id === id)) return false;
    this.sessions.set(digest, { id, openedAt: this.now(), provider: null });
    return true;
  }

  async createSocialSession(id: string, digest: string, provider: 'google', subject: string, issuedAt: number) {
    const added = this.identities.get(`${provider}:${subject}`)?.addedAt ?? Infinity;
    if ((await this.findBySocial(provider, subject))?.id !== id || added > issuedAt || !await this.createSession(id, digest)) return false;
    this.sessions.get(digest)!.provider = provider;
    return true;
  }

  async findBySession(digest: string) {
    const id = this.sessions.get(digest)?.id;
    return id ? this.findById(id) : null;
  }

  async beginErasure(session: string, request: string, allowStart: boolean): Promise<ErasureResult> {
    const earlier = this.erasures.get(session);
    if (earlier?.request === request) return earlier.finished ? { state: 'deleted' } : { state: 'pending', task: earlier.task };
    const id = this.sessions.get(session)?.id;
    const index = this.users.findIndex((user) => user.id === id);
    if (!allowStart || !id || index < 0) return { state: 'signed_out' };
    const [user] = this.users.splice(index, 1);
    for (const [phone, account] of this.usersByPhone) if (account.id === id) this.usersByPhone.delete(phone);
    for (const [key, open] of this.sessions) if (open.id === id) this.sessions.delete(key);
    for (const [key, identity] of this.identities) if (identity.id === id) this.identities.delete(key);
    this.settings.delete(id);
    this.details.delete(id);
    const task = { id, paths: user?.photoPath ? [user.photoPath] : [] };
    this.erasures.set(session, { request, task, finished: false });
    return { state: 'pending', task };
  }

  async listErasures() {
    return [...this.erasures.values()].filter((entry) => !entry.finished).map((entry) => entry.task);
  }

  async finishErasure(id: string) {
    for (const item of this.erasures.values()) {
      if (item.task.id !== id) continue;
      item.task = { id, paths: [] };
      item.finished = true;
      return;
    }
  }

  count() {
    return this.users.length;
  }
}
