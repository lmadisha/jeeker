import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  CATEGORY_NAME_MAX_LENGTH,
  CATEGORY_NAME_MIN_LENGTH,
  REQUIREMENT_NAME_MAX_LENGTH,
  can,
  type AdminCategoriesResponse,
} from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import { sendError, sendJson } from '../http';
import { createMutationReplay, invalid } from '../mutate';
import type {
  AdminCategoryRepository,
  CategorySave,
  RequirementSave,
} from './category.repository';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The exact keys, a trimmed name of the right length, and booleans. A string is the bad field. */
function parse(body: unknown, maxName: number, booleans: string[]) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const fields = body as Record<string, unknown>;
  const unexpected = Object.keys(fields).find((key) => key !== 'name' && !booleans.includes(key));
  if (unexpected !== undefined) return unexpected;
  const name = typeof fields.name === 'string' ? fields.name.trim() : '';
  if ([...name].length < CATEGORY_NAME_MIN_LENGTH || [...name].length > maxName) return 'name';
  const missing = booleans.find((key) => typeof fields[key] !== 'boolean');
  if (missing) return missing;
  return { ...fields, name };
}

/** A-08: categories and their requirements (admin.categories.manage). Super admin only. */
export function createAdminCategoryRoute(accounts: AccountService, categories?: AdminCategoryRepository) {
  const replay = createMutationReplay<CategorySave | RequirementSave>((result) => typeof result !== 'string');

  return async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    response.setHeader('Cache-Control', 'no-store');
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'admin.categories.manage', {}))
      return sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
    const match = path.match(/^\/v1\/admin\/categories(?:\/([^/]+)(?:\/(requirements)(?:\/([^/]+))?)?)?$/);
    if (!match) return sendError(response, 404, 'not_found', 'Not found.');
    const [, id, requirements, requirementId] = match;
    // The list and the create share a path, so does an update; the requirement path adds one segment.
    const allowed = !id ? ['GET', 'POST'] : requirements && !requirementId ? ['POST'] : ['PUT'];
    if (!allowed.includes(request.method ?? '')) {
      response.setHeader('Allow', allowed.join(', '));
      return sendError(response, 405, 'method_not_allowed', `Use ${allowed.join(' or ')} for this endpoint.`);
    }
    if (!categories)
      return sendError(response, 503, 'categories_unavailable', 'Categories are unavailable.');
    if (request.method === 'GET') {
      const body: AdminCategoriesResponse = { categories: await categories.list(me.id) };
      return sendJson(response, 200, body);
    }

    const missing = () => sendError(response, 404, 'not_found', 'Category not found.');
    if ((id && !uuid.test(id)) || (requirementId && !uuid.test(requirementId))) return missing();
    const create = request.method === 'POST';
    return replay(
      request,
      response,
      me.id,
      `category:${request.method}:${id ?? ''}:${requirementId ?? ''}`,
      (body) => {
        if (!id) {
          const input = parse(body, CATEGORY_NAME_MAX_LENGTH, ['needsReview', 'isActive']);
          return typeof input === 'string'
            ? { field: input }
            : { run: () => categories.saveCategory(me.id, null, input as never) };
        }
        if (!requirements) {
          const input = parse(body, CATEGORY_NAME_MAX_LENGTH, ['needsReview', 'isActive']);
          return typeof input === 'string'
            ? { field: input }
            : { run: () => categories.saveCategory(me.id, id, input as never) };
        }
        const input = parse(body, REQUIREMENT_NAME_MAX_LENGTH, ['isActive']);
        return typeof input === 'string'
          ? { field: input }
          : { run: () => categories.saveRequirement(me.id, id, requirementId ?? null, input as never) };
      },
      (result) => {
        if (result === 'not_found') return missing();
        if (result === 'invalid_name') return invalid(response, 'name');
        if (result === 'name_taken')
          return sendError(response, 409, result, 'Another category already has that name.');
        if (result === 'forbidden')
          return sendError(response, 403, 'forbidden', 'Your staff account may not do this.');
        return sendJson(response, create ? 201 : 200, result);
      },
      { requireKey: true },
    );
  };
}
