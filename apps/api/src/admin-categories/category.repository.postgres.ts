import type { AdminCategory } from '@jeeker/shared';

import type { Db } from '../db';
import type {
  AdminCategoryRepository,
  CategoryFailure,
  CategorySave,
  RequirementSave,
} from './category.repository';

// Errors raised by public.save_category and save_category_requirement, by SQLSTATE.
const failures: Record<string, CategoryFailure> = {
  '42501': 'forbidden',
  P0002: 'not_found',
  JK003: 'name_taken',
  '22023': 'invalid_name',
};

async function guarded<T>(work: () => Promise<T>): Promise<T | CategoryFailure> {
  try {
    return await work();
  } catch (error) {
    const failure = failures[(error as { code?: string }).code ?? ''];
    if (failure) return failure;
    throw error;
  }
}

export class PostgresAdminCategoryRepository implements AdminCategoryRepository {
  constructor(private readonly db: Db) {}

  list(actorId: string) {
    return this.db.asUser(actorId, async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        name: string;
        needs_review: boolean;
        is_active: boolean;
        requirements: { id: string; name: string; isActive: boolean }[];
      }>(
        `select c.id, c.name, c.needs_review, c.is_active,
                coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'isActive', r.is_active)
                                           order by r.name, r.id)
                            from public.category_requirements r where r.category_id = c.id), '[]') as requirements
           from public.categories c order by c.name, c.id`,
      );
      return rows.map((row): AdminCategory => ({
        id: row.id,
        name: row.name,
        needsReview: row.needs_review,
        isActive: row.is_active,
        requirements: row.requirements,
      }));
    });
  }

  saveCategory(actorId: string, id: string | null, input: { name: string; needsReview: boolean; isActive: boolean }) {
    return guarded((): Promise<CategorySave> =>
      this.db.asUser(actorId, async (tx) => {
        const saved = await tx.query<{ id: string }>('select public.save_category($1, $2, $3, $4) as id', [
          id,
          input.name,
          input.needsReview,
          input.isActive,
        ]);
        const { rows } = await tx.query<{ id: string; name: string; needs_review: boolean; is_active: boolean }>(
          'select id, name, needs_review, is_active from public.categories where id = $1',
          [saved.rows[0]!.id],
        );
        const row = rows[0]!;
        return {
          category: { id: row.id, name: row.name, needsReview: row.needs_review, isActive: row.is_active },
        };
      }),
    ) as Promise<CategorySave>;
  }

  saveRequirement(
    actorId: string,
    categoryId: string,
    id: string | null,
    input: { name: string; isActive: boolean },
  ) {
    return guarded((): Promise<RequirementSave> =>
      this.db.asUser(actorId, async (tx) => {
        const saved = await tx.query<{ id: string }>(
          'select public.save_category_requirement($1, $2, $3, $4) as id',
          [id, categoryId, input.name, input.isActive],
        );
        const { rows } = await tx.query<{ id: string; name: string; is_active: boolean }>(
          'select id, name, is_active from public.category_requirements where id = $1',
          [saved.rows[0]!.id],
        );
        const row = rows[0]!;
        return { requirement: { id: row.id, name: row.name, isActive: row.is_active } };
      }),
    ) as Promise<RequirementSave>;
  }
}
