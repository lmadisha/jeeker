import { createHash } from 'node:crypto';

export function disputePhotoPrefix(userId: string, bookingId: string) {
  const actor = createHash('sha256').update(userId).digest('hex');
  return `bookings/${bookingId}/disputes/${actor}/`;
}

export function isBookingPhotoKey(key: string, prefix: string) {
  return key.startsWith(prefix) && /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key.slice(prefix.length));
}
