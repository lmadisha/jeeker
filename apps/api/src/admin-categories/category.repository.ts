import type {
  AdminCategory,
  AdminCategoryRequest,
  AdminCategoryResponse,
  AdminRequirementRequest,
  AdminRequirementResponse,
} from '@jeeker/shared';

export type CategoryFailure = 'forbidden' | 'not_found' | 'name_taken' | 'invalid_name';
export type CategorySave = AdminCategoryResponse | CategoryFailure;
export type RequirementSave = AdminRequirementResponse | CategoryFailure;

/** The staff view of categories and their requirements. Every call runs as the signed-in staff member. */
export interface AdminCategoryRepository {
  /** Every category, active or not, by name, each with every requirement, by name. */
  list(actorId: string): Promise<AdminCategory[]>;
  /** Creates when `id` is null, else updates. Changes and the audit entry are one transaction. */
  saveCategory(actorId: string, id: string | null, input: AdminCategoryRequest): Promise<CategorySave>;
  /** Creates under `categoryId` when `id` is null, else updates. Never moves a requirement. */
  saveRequirement(
    actorId: string,
    categoryId: string,
    id: string | null,
    input: AdminRequirementRequest,
  ): Promise<RequirementSave>;
}
