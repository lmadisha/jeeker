import type { IncomingMessage, ServerResponse } from 'node:http';

import { can, PROFILE_PHOTO_READ_TTL_SECONDS, type WorkerProfile } from '@jeeker/shared';

import type { AccountService } from '../accounts/account.service';
import { signedIn } from '../accounts/routes';
import type { StorageAdapter } from '../adapters/storage';
import { sendError, sendJson } from '../http';
import { isJobId } from '../jobs/job.input';
import { signMediaByCategory } from '../offerings/media';
import type { OfferingRepository } from '../offerings/offering.repository';
import type { ProfileService } from './profile.service';

export interface ProfileDeps {
  accounts: AccountService;
  profiles: ProfileService;
  storage?: StorageAdapter;
  offerings?: OfferingRepository;
}

export function createProfileRoutes({ accounts, profiles, storage, offerings }: ProfileDeps) {
  /** GET /v1/workers/{id}/profile */
  return async function workerProfile(request: IncomingMessage, response: ServerResponse, rawId: string) {
    const me = await signedIn(request, response, { service: accounts });
    if (!me) return;
    if (!can(me, 'profiles.view', { ownerId: rawId.toLowerCase() }, 'read')) {
      return sendError(response, 403, 'permission_denied', 'Your account may not do this.', {
        permission: 'profiles.view',
        level_required: 1,
      });
    }
    if (!profiles.available) {
      return sendError(response, 503, 'profiles_unavailable', 'Profiles are unavailable.');
    }
    const found = isJobId(rawId) ? await profiles.worker(me.id, rawId.toLowerCase()) : null;
    if (!found) return sendError(response, 404, 'not_found', 'Worker not found.');
    response.setHeader('Cache-Control', 'no-store');
    let photoUrl: string | null = null;
    if (found.photo_path && storage) {
      try {
        photoUrl = await storage.signedReadUrl(found.photo_path, PROFILE_PHOTO_READ_TTL_SECONDS);
      } catch {
        // The rest of the profile remains available when its photo cannot be signed.
      }
    }
    const media = await signMediaByCategory(storage, found.offerings.length && storage && offerings
      ? await offerings.listMedia(me.id, found.id, true) : []);
    const profile: WorkerProfile = {
      id: found.id,
      first_name: found.first_name,
      photo_url: photoUrl,
      badges: { id_verified: found.id_verified },
      new_worker: found.new_worker,
      offerings: found.offerings.map((offering) => ({
        ...offering, media: media.get(offering.category_id) ?? [],
      })),
    };
    sendJson(response, 200, { profile });
  };
}
