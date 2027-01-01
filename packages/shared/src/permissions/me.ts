import type { AdminLevel, Permission, Scope, UserType } from './matrix';
import type { NotificationKind } from '../notifications';
import type { AppLevel } from './can';

export interface SettingsPatch {
  language?: string;
  notifications?: Partial<Record<NotificationKind, boolean>>;
}

export interface AccountSettings {
  language: string;
  notifications: Record<NotificationKind, boolean>;
}

/** Account fields shared by the read and write endpoints. */
export interface AccountResponse {
  id: string;
  first_name?: string | null;
  surname?: string | null;
  types: UserType[];
  level: AppLevel;
  admin_level: AdminLevel | null;
  suspended: boolean;
  /** True once S-05 is saved. The date of birth itself is never returned. */
  details_complete: boolean;
  settings?: AccountSettings;
  permissions: Partial<Record<Permission, Scope>>;
}

export type SocialProvider = 'google';

/** Body of GET /v1/me. */
export interface MeResponse extends AccountResponse {
  phone: string | null;
  pendingEmail: string | null;
  email: string | null;
  email_verified: boolean;
  photo_url: string | null;
  /** Ways to sign in besides a code. Only for an account that may change them. */
  social_providers?: SocialProvider[];
  policy_urls?: Partial<Record<'terms' | 'privacy' | 'cancellation', string>>;
}

export type AccountDeletionResponse = { deleted: true };

/** Body of PUT /v1/me/photo. */
export interface ProfilePhotoResponse {
  photo_url: string;
}

export interface IdDocument {
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  rejectionReason: string | null;
}

export interface IdDocumentResponse {
  idDocument: IdDocument | null;
}

export type Certificate = IdDocument;

export interface CertificateRequirement {
  id: string;
  name: string;
  categoryName: string;
  certificate: Certificate | null;
}

export interface CertificatesResponse {
  requirements: CertificateRequirement[];
}

export interface CertificateResponse {
  certificate: Certificate;
}

/** For hiding UI. A convenience only: the API checks again on every request. */
export function isPermitted(me: Pick<MeResponse, 'permissions'> | null | undefined, permission: Permission): boolean {
  const scope = me?.permissions[permission];
  return scope === 'yes' || scope === 'own';
}

/** Whether to offer the ID check: a level 1 account that may still take it. */
export function canVerifyId(me: Pick<MeResponse, 'level' | 'permissions'> | null | undefined): boolean {
  return me?.level === 1 && isPermitted(me, 'account.verify_id');
}
