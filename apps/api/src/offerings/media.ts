import { PROFILE_PHOTO_READ_TTL_SECONDS, type OfferingMedia } from '@jeeker/shared';

import type { StorageAdapter } from '../adapters/storage';
import type { OfferingMediaRow } from './offering.repository';

export async function signOfferingMedia(storage: StorageAdapter, { id, kind, file_path }: OfferingMediaRow) {
  return { id, kind, url: await storage.signedReadUrl(file_path, PROFILE_PHOTO_READ_TTL_SECONDS) };
}

export async function signMediaByCategory(storage: StorageAdapter | undefined, rows: OfferingMediaRow[]) {
  const categories = new Map<string, OfferingMedia[]>();
  if (!storage) return categories;
  const signed = await Promise.all(rows.map((row) => signOfferingMedia(storage, row).catch(() => null)));
  for (const [index, item] of signed.entries()) {
    if (!item) continue;
    const { category_id } = rows[index]!;
    const media = categories.get(category_id);
    if (media) media.push(item);
    else categories.set(category_id, [item]);
  }
  return categories;
}
