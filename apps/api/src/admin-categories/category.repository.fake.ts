import { randomUUID } from 'node:crypto';

import type { AdminCategory } from '@jeeker/shared';

import type { InMemoryUserRepository } from '../accounts/user.repository.fake';
import type { FakeAuditRow } from '../admin-audit/audit.repository.fake';
import type { AdminCategoryRepository, CategorySave, RequirementSave } from './category.repository';

interface FakeCategory { id: string; name: string; needs_review: boolean; is_active?: boolean }
interface FakeRequirement { id: string; categoryId: string; name: string; isActive: boolean }

/**
 * Edits the same arrays the job, offering and certificate fakes read, so a new category shows up in
 * Post a job and Add a category the way it does with the database.
 */
export class InMemoryAdminCategoryRepository implements AdminCategoryRepository {
  readonly audit: FakeAuditRow[] = [];

  constructor(
    private readonly users: InMemoryUserRepository,
    private readonly categories: FakeCategory[],
    private readonly requirements: FakeRequirement[],
  ) {}

  private async isSuper(actorId: string) {
    const actor = await this.users.findById(actorId);
    return actor?.adminLevel === 'super_admin' && !actor.suspended;
  }

  private record(actorId: string, action: string, targetType: string, targetId: string, details: object) {
    this.audit.push({
      id: randomUUID(), createdAt: new Date().toISOString(), actorId, action, targetType, targetId, details,
    });
  }

  /** The fields that differ, as the database function records them. */
  private changes(old: Record<string, unknown>, next: Record<string, unknown>) {
    const keys = Object.keys(next).filter((key) => old[key] !== next[key]);
    return {
      from: Object.fromEntries(keys.map((key) => [key, old[key]])),
      to: Object.fromEntries(keys.map((key) => [key, next[key]])),
      changed: keys.length > 0,
    };
  }

  async list(): Promise<AdminCategory[]> {
    return this.categories
      .map((c) => ({
        id: c.id,
        name: c.name,
        needsReview: c.needs_review,
        isActive: c.is_active !== false,
        requirements: this.requirements
          .filter((r) => r.categoryId === c.id)
          .map(({ id, name, isActive }) => ({ id, name, isActive }))
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  async saveCategory(actorId: string, id: string | null, input: { name: string; needsReview: boolean; isActive: boolean }): Promise<CategorySave> {
    if (!(await this.isSuper(actorId))) return 'forbidden';
    const name = input.name.trim();
    const existing = id === null ? undefined : this.categories.find((c) => c.id === id);
    if (id !== null && !existing) return 'not_found';
    if (this.categories.some((c) => c !== existing && c.name.toLowerCase() === name.toLowerCase())) return 'name_taken';
    const next = { name, needs_review: input.needsReview, is_active: input.isActive };
    const shape = ({ name, needs_review, is_active }: { name: string; needs_review: boolean; is_active?: boolean }) =>
      ({ name, needs_review, is_active: is_active !== false });
    let saved = existing;
    if (!existing) {
      saved = { id: randomUUID(), ...next };
      this.categories.push(saved);
      this.record(actorId, 'category.create', 'category', saved.id, { to: shape(saved) });
    } else {
      const diff = this.changes(shape(existing), shape(next));
      if (diff.changed) {
        Object.assign(existing, next);
        this.record(actorId, 'category.update', 'category', existing.id, { from: diff.from, to: diff.to });
      }
    }
    const { id: savedId, ...rest } = saved!;
    return { category: { id: savedId, name: rest.name, needsReview: rest.needs_review, isActive: rest.is_active !== false } };
  }

  async saveRequirement(actorId: string, categoryId: string, id: string | null, input: { name: string; isActive: boolean }): Promise<RequirementSave> {
    if (!(await this.isSuper(actorId))) return 'forbidden';
    const name = input.name.trim();
    const existing = id === null ? undefined : this.requirements.find((r) => r.id === id && r.categoryId === categoryId);
    if (id === null ? !this.categories.some((c) => c.id === categoryId) : !existing) return 'not_found';
    let saved = existing;
    if (!existing) {
      saved = { id: randomUUID(), categoryId, name, isActive: input.isActive };
      this.requirements.push(saved);
      this.record(actorId, 'category_requirement.create', 'category_requirement', saved.id, {
        to: { category_id: categoryId, name, is_active: input.isActive },
      });
    } else {
      const diff = this.changes(
        { name: existing.name, is_active: existing.isActive },
        { name, is_active: input.isActive },
      );
      if (diff.changed) {
        Object.assign(existing, { name, isActive: input.isActive });
        this.record(actorId, 'category_requirement.update', 'category_requirement', existing.id, {
          from: diff.from, to: diff.to,
        });
      }
    }
    return { requirement: { id: saved!.id, name: saved!.name, isActive: saved!.isActive } };
  }
}
