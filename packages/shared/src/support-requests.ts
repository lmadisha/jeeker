import { SUPPORT_MESSAGE_MAX_LENGTH } from './constants';

export const SUPPORT_CATEGORIES = ['account', 'payment', 'booking', 'safety', 'other'] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export interface CreateSupportRequest {
  category: SupportCategory;
  message: string;
  bookingId?: string;
}

export interface SupportRequest {
  id: string;
  userId: string;
  category: SupportCategory;
  message: string;
  bookingId: string | null;
  status: 'open' | 'closed';
  createdAt: string;
  closedAt: string | null;
  closedBy: string | null;
}

export interface SupportRequestResponse { request: SupportRequest }
export interface SupportRequestsResponse { requests: SupportRequest[] }

export function validSupportMessage(message: string): boolean {
  const trimmed = message.trim();
  return trimmed.length > 0 && [...trimmed].length <= SUPPORT_MESSAGE_MAX_LENGTH
    && !/[\u0000\uD800-\uDFFF]/u.test(trimmed);
}
