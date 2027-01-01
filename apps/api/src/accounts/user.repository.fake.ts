import { randomUUID } from 'node:crypto';

import type { SettingsPatch, UserType } from '@jeeker/shared';

import type { ErasureResult, ErasureTask, UserAccount, UserDetails, UserRepository } from './user.repository';

/** Fake for tests and local development. Never imported by the production entry. */
export class InMemoryUserRepository implements UserRepository {
  /** Full details are kept here so tests can check what was saved. */
  readonly details = new Map<string, UserDetails>();
  private readonly settings = new Map<string, SettingsPatch>();
  private readonly usersByPhone = new Map<string, UserAccount>();
  private readonly sessions = new Map<string, string>();
  private readonly identities = new Map<string, string>();
  private readonly erasures = new Map<string, { request: string; task: ErasureTask; finished: boolean }>();

  constructor(readonly users: UserAccount[]) {}

  async findById(id: string) {
    return this.users.find((user) => user.id === id) ?? null;
  }

  async readEmail(id: string) {
    const user = await this.findById(id);
    return { email: user?.email ?? null, emailVerified: user?.emailVerified ?? false, pendingEmail: user?.pendingEmail ?? null };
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
    const id = this.identities.get(`${provider}:${subject}`);
    const user = this.users.find((user) => user.id === id);
    return user && !user.adminLevel ? { id: user.id } : null;
  }

  async addSocial(session: string, provider: 'google', subject: string) {
    const user = await this.findBySession(session);
    if (!user || user.adminLevel || user.suspended) return false;
    const key = `${provider}:${subject}`;
    const owner = this.identities.get(key);
    if (owner) return owner === user.id;
    for (const [other, id] of this.identities) if (id === user.id && other.startsWith(`${provider}:`)) return false;
    this.identities.set(key, user.id);
    return true;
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
    this.sessions.set(digest, id);
    return true;
  }

  async findBySession(digest: string) {
    const id = this.sessions.get(digest);
    return id ? this.findById(id) : null;
  }

  async beginErasure(session: string, request: string, allowStart: boolean): Promise<ErasureResult> {
    const earlier = this.erasures.get(session);
    if (earlier?.request === request) return earlier.finished ? { state: 'deleted' } : { state: 'pending', task: earlier.task };
    const id = this.sessions.get(session);
    const index = this.users.findIndex((user) => user.id === id);
    if (!allowStart || !id || index < 0) return { state: 'signed_out' };
    const [user] = this.users.splice(index, 1);
    for (const [phone, account] of this.usersByPhone) if (account.id === id) this.usersByPhone.delete(phone);
    for (const [key, userId] of this.sessions) if (userId === id) this.sessions.delete(key);
    for (const [key, userId] of this.identities) if (userId === id) this.identities.delete(key);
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
