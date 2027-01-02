import type { CreateSupportRequest, SupportRequestResponse, SupportRequestsResponse } from '@jeeker/shared';
import { accountDeletion, type AccountDeletionStorage } from './account-deletion';
import { emailEditor, type EmailAccount, type EmailMode } from './email-editor';
import { settingsEditor } from './settings-editor';
import { chatReceipts, offlineRead, offlineReadKey, offlineSnapshot } from './offline-cache';
import { createOfflineQueue, type OfflineQueue, type OfflineQueueStorage } from './offline-queue';
import { apiUnreachable, beginReachabilityCheck, browserOffline } from './request-state';

export { isAccountDeletionSession } from './account-deletion';

export { blocksOfflineAction, decodeOfflineSession, setOfflineSession, suspendOfflineSession, type OfflineAction, type OfflineSession, type OfflineStorage } from './offline-cache';

export { emptyOfflineQueue, type OfflineQueue, type OfflineQueueStorage } from './offline-queue';

export { accountPrerequisite, apiUnreachable, canSendAgain, requestState, subscribeToApiReachability, type RequestError } from './request-state';

import { PAYMENT_WAIT, paymentWaitState, PROFILE_PHOTO_MAX_BYTES } from '@jeeker/shared';
import type {
  AccountResponse,
  PhoneChannel,
  SettingsPatch,
  AdminCategoriesResponse,
  AdminCategoryRequest,
  AdminCategoryResponse,
  AdminLevelRequest,
  AdminLevelResponse,
  AdminOverviewResponse,
  LatestReconciliationResponse,
  AdminSuspendRequest,
  AdminSuspendResponse,
  AdminUserResponse,
  AdminUserSearchResponse,
  AdminRequirementRequest,
  AdminRequirementResponse,
  AuditLogResponse,
  StaffResponse,
  AdminDisputeDetailResponse,
  AdminDisputeQueueResponse,
  DisputeResolutionRequest,
  DisputeResolutionResponse,
  FailedPaymentKind,
  FailedPaymentsResponse,
  RetryFailedPaymentResponse,
  JobDecisionRequest,
  JobDecisionResponse,
  JobReviewDetailResponse,
  JobReviewQueueResponse,
  ReportDecisionRequest,
  ReportDecisionResponse,
  ReportQueueResponse,
  VerificationDecisionRequest,
  VerificationItem,
  VerificationDecisionResponse,
  VerificationImageResponse,
  VerificationQueueResponse,
  ApplicationDraft,
  Booking,
  BookingCancelResponse,
  BookingCancellationQuoteResponse,
  BookingCheckoutResponse,
  BookingDetailResponse,
  BookingListResponse,
  EarningsResponse,
  BookingProofPhoto,
  BookingReview,
  BookingReviewInput,
  Category,
  ChatMessage,
  ChatMessages,
  ChatThreadSummary,
  CheckoutReturnTo,
  CreateReportInput,
  DeviceRegistration,
  HireApplicationResponse,
  HirePreview,
  CertificateResponse,
  CertificatesResponse,
  IdDocument,
  IdDocumentResponse,
  Job,
  JobApplicant,
  JobApplication,
  JobDetail,
  JobInput,
  JobSummary,
  JobUpdate,
  MarkNotificationsRead,
  MeResponse,
  MyApplication,
  NotificationsPage,
  PaymentItem,
  PaymentReceipt,
  PaymentReceiptResponse,
  PaymentsResponse,
  Offering,
  OfferingInput,
  OfferingMedia,
  OfferingWithMedia,
  OpenJobCard,
  OpenJobDetail,
  OpenJobsFilters,
  OpenJobsPage,
  OpenReport,
  PayoutAccountInput,
  PayoutAccountSaved,
  PayoutAccountStatus,
  ProfilePhotoResponse,
  RaiseDisputeResponse,
  RecommendedJob,
  RecommendedJobCard,
  SocialProvider,
  UserType,
  WorkerProfile,
} from '@jeeker/shared';

import { createChatThread, type ChatThreadState } from './chat-session';

export { watchChat, type ChatThreadState } from './chat-session';
export type { AccountDeletionState } from './account-deletion';

// The browser's File/Blob shape, without making the shared client depend on DOM types.
type PhotoBody = ArrayBuffer | { size?: number; arrayBuffer(): Promise<ArrayBuffer> };

/** The slice of `fetch` the client uses, so it runs on a phone, in a browser and in tests. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string | ArrayBuffer },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface PublicClientOptions {
  baseUrl: string;
  fetch?: FetchLike;
  /** Require a live response where stale data would drive a state transition. */
  liveOnly?: boolean;
}

export interface ClientOptions extends PublicClientOptions {
  /** The session token from sign-in. */
  getToken: () => Promise<string | null> | string | null;
}

/** An error response in the shape from docs/api.md. `status` 0 with code `network_error` means no response. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

type ErrorBody = { error?: { code?: string; message?: string; details?: Record<string, unknown> } };

async function call<T>(
  { baseUrl, fetch: doFetch, liveOnly }: PublicClientOptions,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown,
  rawBody?: ArrayBuffer,
): Promise<T> {
  const readKey = method === 'GET' && offlineReadKey(path);
  const token = headers.Authorization?.slice('Bearer '.length);
  const snapshot = readKey ? offlineSnapshot<T>(baseUrl, token, readKey) : undefined;
  const sessionSnapshot = offlineSnapshot(baseUrl, token, path);
  const readCached = () => !liveOnly && readKey ? offlineRead(baseUrl, token, readKey, snapshot?.read()) : undefined;
  if (browserOffline()) {
    const cached = readCached();
    if (cached !== undefined) return cached;
    throw new ApiError(0, 'network_error', 'Could not reach the server.');
  }
  const send = doFetch ?? (globalThis as unknown as { fetch: FetchLike }).fetch;
  const reportReachability = beginReachabilityCheck();
  let response;
  try {
    response = await send(`${baseUrl}${path}`, {
      method,
      headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      ...(rawBody !== undefined
        ? { body: rawBody }
        : body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    reportReachability(true);
    const cached = readCached();
    if (cached !== undefined) return cached;
    throw new ApiError(0, 'network_error', 'Could not reach the server.');
  }
  let parsed: T | ErrorBody | null = null;
  try {
    parsed = (await response.json()) as T | ErrorBody;
  } catch (error) {
    // An empty or malformed body is a SyntaxError. Anything else means the connection dropped mid-body.
    if (!(error instanceof SyntaxError)) {
      reportReachability(true);
      const cached = readCached();
      if (cached !== undefined) return cached;
      throw new ApiError(0, 'network_error', 'Could not reach the server.');
    }
  }
  reportReachability(false);
  if (!response.ok) {
    const error =
      parsed && typeof parsed === 'object' && 'error' in parsed ? parsed.error : undefined;
    if (response.status === 401 || error?.code === 'account_suspended') {
      sessionSnapshot?.forget(true);
    } else if (response.status === 403 || response.status === 404) {
      snapshot?.forget();
    }
    throw new ApiError(
      response.status,
      // The firewall's 429 has an empty body, a page or a code of its own.
      response.status === 429 ? 'rate_limited' : error?.code ?? 'unknown',
      error?.message ?? 'Request failed.',
      error?.details,
    );
  }
  if (path === '/v1/me' && parsed && typeof parsed === 'object' && 'suspended' in parsed && parsed.suspended) {
    sessionSnapshot?.forget(true);
  } else {
    snapshot?.write(parsed as T);
  }
  return parsed as T;
}

export async function getMe(options: ClientOptions): Promise<MeResponse> {
  const token = await options.getToken();
  return call<MeResponse>(
    options,
    'GET',
    '/v1/me',
    token ? { Authorization: `Bearer ${token}` } : {},
  );
}

export async function saveEmail(options: ClientOptions, email: string, idempotencyKey = newIdempotencyKey()) {
  return call<MeResponse>(options, 'POST', '/v1/me/email', {
    ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey,
  }, { email });
}

export async function verifyEmail(options: ClientOptions, pin: string, idempotencyKey = newIdempotencyKey()) {
  return call<MeResponse>(options, 'POST', '/v1/me/email/verify', {
    ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey,
  }, { pin });
}

export const me = {
  phone: {
    request: async (options: ClientOptions, target: string | PhonePinRequest, key = newIdempotencyKey()) => {
      await call<null>(options, 'POST', '/v1/me/phone', {
        ...(await staffHeaders(options)), 'Idempotency-Key': key,
      }, typeof target === 'string' ? { phone: target } : target);
    },
    verify: async (options: ClientOptions, phone: string, pin: string, key = newIdempotencyKey()) =>
      call<MeResponse>(options, 'POST', '/v1/me/phone/verify', {
        ...(await staffHeaders(options)), 'Idempotency-Key': key,
      }, { phone, pin }),
  },
  social: {
    /** Adds Google to the signed-in account. Only right after a sign-in. */
    add: async (options: ClientOptions, ticket: SocialProof, key = newIdempotencyKey()) => {
      await call<null>(options, 'POST', '/v1/me/social', {
        ...(await staffHeaders(options)), 'Idempotency-Key': key,
      }, ticket);
    },
    remove: async (options: ClientOptions, provider: SocialProvider, key = newIdempotencyKey()) => {
      const token = await options.getToken();
      const forget = () => offlineSnapshot<MeResponse | undefined>(options.baseUrl, token ?? undefined, '/v1/me')?.update((saved) =>
        saved && { ...saved, social_providers: undefined });
      // Without an answer the provider may be gone too. So the saved copy of the account names none until the next read.
      forget();
      try {
        await call<null>(options, 'DELETE', `/v1/me/social/${provider}`, {
          ...(await staffHeaders(options)), 'Idempotency-Key': key,
        });
      } finally {
        // A read while the request was on its way has saved it again.
        forget();
      }
    },
  },
};

export function createEmailEditor(options: ClientOptions, mode: EmailMode, initial?: EmailAccount) {
  return emailEditor({
    mode,
    initial,
    read: () => getMe({ ...options, liveOnly: true }),
    save: (email, key) => saveEmail(options, email, key),
    verify: (pin, key) => verifyEmail(options, pin, key),
    newKey: newIdempotencyKey,
    requestError: (error) => error instanceof ApiError ? error : { code: 'unknown' },
  });
}

export async function getAdminOverview(options: ClientOptions): Promise<AdminOverviewResponse> {
  const token = await options.getToken();
  return call<AdminOverviewResponse>(
    options,
    'GET',
    '/v1/admin/overview',
    token ? { Authorization: `Bearer ${token}` } : {},
  );
}

const staffHeaders = async (options: ClientOptions): Promise<Record<string, string>> => {
  const token = await options.getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

export async function getLatestReconciliation(options: ClientOptions): Promise<LatestReconciliationResponse> {
  return call(options, 'GET', '/v1/admin/reconciliation/latest', await staffHeaders(options));
}

/** ID documents and certificates share the queue but have separate ids and endpoints. */
const verificationPath = (kind: VerificationItem['kind'], id: string) =>
  `/v1/admin/${kind === 'certificate' ? 'certificates' : 'verifications'}/${encodeURIComponent(id)}`;

export async function listVerifications(options: ClientOptions): Promise<VerificationQueueResponse> {
  return call(options, 'GET', '/v1/admin/verifications', await staffHeaders(options));
}

/** A short-lived link to the submitted image. Do not store or log it. */
export async function getVerificationImage(
  options: ClientOptions, id: string, kind: VerificationItem['kind'] = 'id_document',
): Promise<VerificationImageResponse> {
  return call(options, 'GET', `${verificationPath(kind, id)}/image`, await staffHeaders(options));
}

/** Retry the same decision with the same key. */
export async function decideVerification(
  options: ClientOptions, id: string, input: VerificationDecisionRequest, idempotencyKey = newIdempotencyKey(),
  kind: VerificationItem['kind'] = 'id_document',
): Promise<VerificationDecisionResponse> {
  return call(
    options, 'POST', `${verificationPath(kind, id)}/decision`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

export async function listJobsInReview(options: ClientOptions): Promise<JobReviewQueueResponse> {
  return call(options, 'GET', '/v1/admin/jobs/in-review', await staffHeaders(options));
}

export async function getJobForReview(options: ClientOptions, id: string): Promise<JobReviewDetailResponse> {
  return call(options, 'GET', `/v1/admin/jobs/${encodeURIComponent(id)}`, await staffHeaders(options));
}

/** Retry the same decision with the same key. */
export async function decideJob(
  options: ClientOptions, id: string, input: JobDecisionRequest, idempotencyKey = newIdempotencyKey(),
): Promise<JobDecisionResponse> {
  return call(
    options, 'POST', `/v1/admin/jobs/${encodeURIComponent(id)}/decision`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

export async function listAdminDisputes(options: ClientOptions): Promise<AdminDisputeQueueResponse> {
  return call(options, 'GET', '/v1/admin/disputes', await staffHeaders(options));
}

export async function getAdminDispute(options: ClientOptions, id: string): Promise<AdminDisputeDetailResponse> {
  return call(options, 'GET', `/v1/admin/disputes/${encodeURIComponent(id)}`, await staffHeaders(options));
}

export async function resolveAdminDispute(
  options: ClientOptions, id: string, input: DisputeResolutionRequest, idempotencyKey: string,
): Promise<DisputeResolutionResponse> {
  return call(
    options, 'POST', `/v1/admin/disputes/${encodeURIComponent(id)}/resolve`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

export async function listFailedPayments(options: ClientOptions): Promise<FailedPaymentsResponse> {
  return call(options, 'GET', '/v1/admin/failed-payments', await staffHeaders(options));
}

/** Retry the same request with the same key. */
export async function retryFailedPayment(
  options: ClientOptions, kind: FailedPaymentKind, id: string, idempotencyKey: string,
): Promise<RetryFailedPaymentResponse> {
  return call(
    options, 'POST', `/v1/admin/failed-payments/${kind}/${encodeURIComponent(id)}/retry`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey },
  );
}

export async function listOpenReports(options: ClientOptions): Promise<ReportQueueResponse> {
  return call(options, 'GET', '/v1/admin/reports', await staffHeaders(options));
}

/** Retry the same decision with the same key. */
export async function decideReport(
  options: ClientOptions, id: string, input: ReportDecisionRequest, idempotencyKey = newIdempotencyKey(),
): Promise<ReportDecisionResponse> {
  return call(
    options, 'POST', `/v1/admin/reports/${encodeURIComponent(id)}/decision`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

export async function listAuditLog(
  options: ClientOptions, query: { cursor?: string; targetType?: string } = {},
): Promise<AuditLogResponse> {
  const params = [
    query.cursor && `cursor=${encodeURIComponent(query.cursor)}`,
    query.targetType && `targetType=${encodeURIComponent(query.targetType)}`,
  ].filter(Boolean);
  const suffix = params.length ? `?${params.join('&')}` : '';
  return call(options, 'GET', `/v1/admin/audit-log${suffix}`, await staffHeaders(options));
}

export async function listStaff(options: ClientOptions): Promise<StaffResponse> {
  return call(options, 'GET', '/v1/admin/staff', await staffHeaders(options));
}

/** A null level removes staff access. Retry the same change with the same key. */
export async function setAdminLevel(
  options: ClientOptions, userId: string, input: AdminLevelRequest, idempotencyKey = newIdempotencyKey(),
): Promise<AdminLevelResponse> {
  return call(
    options, 'PUT', `/v1/admin/users/${encodeURIComponent(userId)}/admin-level`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

/** Staff search: an exact E.164 phone number or a name prefix of at least two characters. */
export async function searchUsers(options: ClientOptions, q: string): Promise<AdminUserSearchResponse> {
  return call(options, 'GET', `/v1/admin/users?q=${encodeURIComponent(q)}`, await staffHeaders(options));
}

export async function getAdminUser(options: ClientOptions, userId: string): Promise<AdminUserResponse> {
  return call(options, 'GET', `/v1/admin/users/${encodeURIComponent(userId)}`, await staffHeaders(options));
}

/** Suspend or restore. Retry the same change with the same key. */
export async function setUserSuspended(
  options: ClientOptions, userId: string, input: AdminSuspendRequest, idempotencyKey = newIdempotencyKey(),
): Promise<AdminSuspendResponse> {
  return call(
    options, 'POST', `/v1/admin/users/${encodeURIComponent(userId)}/suspend`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

/** A-08: every category, active or not, with its requirements. */
export async function listAdminCategories(options: ClientOptions): Promise<AdminCategoriesResponse> {
  return call(options, 'GET', '/v1/admin/categories', await staffHeaders(options));
}

/** Creates when `id` is null, else updates. Retry the same save with the same key. */
export async function saveAdminCategory(
  options: ClientOptions, id: string | null, input: AdminCategoryRequest, idempotencyKey = newIdempotencyKey(),
): Promise<AdminCategoryResponse> {
  return call(
    options, id ? 'PUT' : 'POST', `/v1/admin/categories${id ? `/${encodeURIComponent(id)}` : ''}`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

/** Creates when `id` is null, else updates. Deactivate a requirement with isActive false. */
export async function saveAdminRequirement(
  options: ClientOptions, categoryId: string, id: string | null, input: AdminRequirementRequest,
  idempotencyKey = newIdempotencyKey(),
): Promise<AdminRequirementResponse> {
  return call(
    options, id ? 'PUT' : 'POST',
    `/v1/admin/categories/${encodeURIComponent(categoryId)}/requirements${id ? `/${encodeURIComponent(id)}` : ''}`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input,
  );
}

/** Upload a browser Blob/File or native image bytes. Use the same key when retrying the same image. */
export async function uploadProfilePhoto(
  options: ClientOptions,
  photo: PhotoBody,
  contentType: string,
  idempotencyKey = newIdempotencyKey(),
): Promise<ProfilePhotoResponse> {
  const token = await options.getToken();
  const bytes = 'arrayBuffer' in photo ? await photo.arrayBuffer() : photo;
  return call<ProfilePhotoResponse>(
    options,
    'PUT',
    '/v1/me/photo',
    {
      ...(token && { Authorization: `Bearer ${token}` }),
      'Content-Type': contentType,
      'Idempotency-Key': idempotencyKey,
    },
    undefined,
    bytes,
  );
}

export async function getIdDocument(options: ClientOptions): Promise<IdDocumentResponse> {
  const token = await options.getToken();
  return call(options, 'GET', '/v1/me/id-document', token ? { Authorization: `Bearer ${token}` } : {});
}

/** Keep the key stable when retrying the same selected image. */
export async function uploadIdDocument(
  options: ClientOptions, photo: PhotoBody, contentType: string, idempotencyKey: string,
): Promise<{ idDocument: IdDocument }> {
  return uploadPrivateImage(options, '/v1/me/id-document', photo, contentType, idempotencyKey);
}

export async function getMyCertificates(options: ClientOptions): Promise<CertificatesResponse> {
  const token = await options.getToken();
  return call(options, 'GET', '/v1/me/certificates', token ? { Authorization: `Bearer ${token}` } : {});
}

/** GET /v1/me/payout-account (W-14). Whether an account is saved, never the provider token. */
export async function getPayoutAccount(options: ClientOptions): Promise<PayoutAccountStatus> {
  const token = await options.getToken();
  return call(options, 'GET', '/v1/me/payout-account', token ? { Authorization: `Bearer ${token}` } : {});
}

/** POST /v1/me/payout-account. The details go to the payment provider; keep the key when retrying the same details. */
export async function savePayoutAccount(
  options: ClientOptions, input: PayoutAccountInput, idempotencyKey: string,
): Promise<PayoutAccountSaved> {
  const token = await options.getToken();
  return call(options, 'POST', '/v1/me/payout-account', {
    ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey,
  }, input);
}

/** Keep the key stable when retrying the same image for the same requirement. */
export async function uploadCertificate(
  options: ClientOptions, requirementId: string, photo: PhotoBody, contentType: string, idempotencyKey: string,
): Promise<CertificateResponse> {
  return uploadPrivateImage(options, `/v1/me/certificates/${encodeURIComponent(requirementId)}`, photo, contentType, idempotencyKey);
}

async function uploadPrivateImage<T>(
  options: ClientOptions, path: string, photo: PhotoBody, contentType: string, idempotencyKey: string,
): Promise<T> {
  const token = await options.getToken();
  const bytes = 'arrayBuffer' in photo ? await photo.arrayBuffer() : photo;
  return call(options, 'PUT', path, {
    ...(token && { Authorization: `Bearer ${token}` }),
    'Content-Type': contentType,
    'Idempotency-Key': idempotencyKey,
  }, undefined, bytes);
}

/** A v4 UUID for `Idempotency-Key`. Not for secrets, so the Math.random fallback is fine. */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : (r % 4) + 8).toString(16);
  });
}

/** Keeps one `Idempotency-Key` while the request is unchanged, so a retry after a lost reply replays it. */
export function keyPerRequest() {
  let last: { request: string; key: string } | undefined;
  return (...request: unknown[]) => {
    const text = JSON.stringify(request);
    if (last?.request !== text) last = { request: text, key: newIdempotencyKey() };
    return last.key;
  };
}

const devicesPath = '/v1/me/devices';

async function mutateDevice<T>(
  options: ClientOptions, method: string, path: string, idempotencyKey: string, body?: DeviceRegistration,
) {
  const token = await options.getToken();
  return call<T>(options, method, path, {
    ...(token && { Authorization: `Bearer ${token}` }),
    'Idempotency-Key': idempotencyKey,
  }, body);
}

export async function registerDevice(
  options: ClientOptions, device: DeviceRegistration, idempotencyKey = newIdempotencyKey(),
): Promise<void> {
  await mutateDevice(options, 'PUT', devicesPath, idempotencyKey, device);
}

export async function unregisterDevice(
  options: ClientOptions, token: string, idempotencyKey = newIdempotencyKey(),
): Promise<void> {
  await mutateDevice(options, 'DELETE', `${devicesPath}/${encodeURIComponent(token)}`, idempotencyKey);
}

export function sendTestPush(options: ClientOptions, idempotencyKey = newIdempotencyKey()) {
  return mutateDevice<{ sent: number }>(options, 'POST', `${devicesPath}/test`, idempotencyKey);
}

export type PhonePinRequest = { phone: string; channel?: PhoneChannel };

export type SignInIdentity = { phone: string; email?: never } | { email: string; phone?: never };

/** POST /v1/auth/pin. Pass the same key when retrying one tap; omit it for a deliberate resend. */
export async function requestPin(
  options: PublicClientOptions,
  identity: string | SignInIdentity | (PhonePinRequest & { email?: never }),
  idempotencyKey = newIdempotencyKey(),
) {
  await call<null>(
    options,
    'POST',
    '/v1/auth/pin',
    { 'Idempotency-Key': idempotencyKey },
    typeof identity === 'string' ? { phone: identity } : identity,
  );
}

/** POST /v1/auth/session. */
export function createSession(
  options: PublicClientOptions,
  identity: string | SignInIdentity,
  pin: string,
  idempotencyKey = newIdempotencyKey(),
) {
  return call<{ token: string }>(
    options,
    'POST',
    '/v1/auth/session',
    { 'Idempotency-Key': idempotencyKey },
    { ...(typeof identity === 'string' ? { phone: identity } : identity), pin },
  );
}

/** GET /v1/auth/social: the providers that the button may offer. */
export function socialProviders(options: PublicClientOptions) {
  return call<{ providers: 'google'[] }>(options, 'GET', '/v1/auth/social', {});
}

/** POST /v1/auth/social/google/start. `challenge` is the base64url SHA-256 of a verifier that the browser keeps. */
export function startSocialSignIn(options: PublicClientOptions, challenge: string, idempotencyKey = newIdempotencyKey()) {
  return call<{ url: string }>(
    options, 'POST', '/v1/auth/social/google/start', { 'Idempotency-Key': idempotencyKey }, { challenge },
  );
}

/** GET /v1/auth/social/google/nonce: what Google's dialog on a phone needs. New on every call. */
export function googleNonce(options: PublicClientOptions) {
  return call<{ client_id: string; nonce: string; state: string; verifier: string }>(
    options, 'GET', '/v1/auth/social/google/nonce', {},
  );
}

/** POST /v1/auth/social/google/token. Keep the key when retrying the same answer of Google. */
export function exchangeGoogleToken(
  options: PublicClientOptions, body: { id_token: string; state: string }, idempotencyKey = newIdempotencyKey(),
) {
  return call<{ ticket: string }>(
    options, 'POST', '/v1/auth/social/google/token', { 'Idempotency-Key': idempotencyKey }, body,
  );
}

/** What the browser or app holds after Google: the ticket, and the verifier whose challenge is inside it. */
export type SocialProof = { ticket: string; verifier: string };

/** POST /v1/auth/social/session. Keep the key when retrying the same ticket. */
export function finishSocialSignIn(options: PublicClientOptions, ticket: SocialProof, idempotencyKey = newIdempotencyKey()) {
  return call<{ token: string; code_required?: never } | { code_required: true; token?: never }>(
    options, 'POST', '/v1/auth/social/session', { 'Idempotency-Key': idempotencyKey }, ticket,
  );
}

/** Sets the user's types. Pass the same `idempotencyKey` when retrying the same choice. */
export async function setRoles(
  options: ClientOptions,
  types: UserType[],
  idempotencyKey: string,
): Promise<AccountResponse> {
  const token = await options.getToken();
  return call<AccountResponse>(
    options,
    'POST',
    '/v1/me/roles',
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    { types },
  );
}

/** PATCH /v1/me: basic details (S-05). `dateOfBirth` is YYYY-MM-DD and optional for saved details. Pass the same key when retrying the same details. */
export async function updateDetails(
  options: ClientOptions,
  details: { firstName: string; surname: string; dateOfBirth?: string },
  idempotencyKey: string,
): Promise<AccountResponse> {
  const token = await options.getToken();
  return call<AccountResponse>(
    options,
    'PATCH',
    '/v1/me',
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    { first_name: details.firstName, surname: details.surname, date_of_birth: details.dateOfBirth },
  );
}

/** PATCH /v1/me: merge only the supplied settings. */
export async function updateSettings(options: ClientOptions, settings: SettingsPatch, idempotencyKey: string) {
  const token = await options.getToken();
  return call<AccountResponse>(
    options, 'PATCH', '/v1/me',
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    { settings },
  );
}

export function createSettingsEditor(options: ClientOptions) {
  return settingsEditor({
    read: () => getMe(options),
    write: (patch, key) => updateSettings(options, patch, key),
    newKey: newIdempotencyKey,
    requestError: (error) => error instanceof ApiError ? { status: error.status, code: error.code } : { code: 'unknown' },
  });
}

/** POST /v1/me/delete. Retries use the original confirmed request and its key. */
export async function deleteAccount(options: ClientOptions, idempotencyKey: string): Promise<{ deleted: true }> {
  const token = await options.getToken();
  const result = await call<{ deleted: true }>(
    options, 'POST', '/v1/me/delete',
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    { confirm: true },
  );
  if (result?.deleted !== true) throw new ApiError(0, 'unknown', 'Account deletion could not be verified.');
  return result;
}

export function createAccountDeletion(options: PublicClientOptions, storage: AccountDeletionStorage) {
  return accountDeletion({
    ...storage,
    send: async ({ token, key }) => { await deleteAccount({ ...options, getToken: () => token }, key); },
    newKey: newIdempotencyKey,
    errorCode: (error) => error instanceof ApiError ? error.code : 'unknown',
  });
}

/** GET /v1/categories: the active categories, for step 1 of C-02. */
export async function listCategories(options: ClientOptions): Promise<Category[]> {
  const token = await options.getToken();
  const result = await call<{ categories: Category[] }>(
    options,
    'GET',
    '/v1/categories',
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.categories;
}

/** POST /v1/jobs (C-02). Pass the same key when retrying the same job, and a new one for changed details. */
export async function postJob(
  options: ClientOptions,
  job: JobInput,
  idempotencyKey: string,
): Promise<Job> {
  const token = await options.getToken();
  return call<Job>(
    options,
    'POST',
    '/v1/jobs',
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    job,
  );
}

// A response can be interrupted after the server commits. Retry these writes
// with their original keys when the success receipt could not be read.
function offlineWriteReceipt<T>(value: T | null | undefined): T {
  if (value == null) throw new ApiError(0, 'network_error', 'Could not read the server response.');
  return value;
}

export async function applyToJob(
  options: ClientOptions,
  jobId: string,
  input: { note?: string },
  idempotencyKey = newIdempotencyKey(),
): Promise<JobApplication> {
  const token = await options.getToken();
  const result = await call<{ application: JobApplication }>(
    options,
    'POST',
    `/v1/jobs/${encodeURIComponent(jobId)}/applications`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    input,
  );
  return offlineWriteReceipt(result?.application);
}

/** POST /v1/jobs/{id}/draft-note (W-05). Reads only: a suggested note the worker edits before applying. */
export async function draftApplicationNote(options: ClientOptions, jobId: string): Promise<ApplicationDraft> {
  const token = await options.getToken();
  return call<ApplicationDraft>(
    options,
    'POST',
    `/v1/jobs/${encodeURIComponent(jobId)}/draft-note`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
}

export async function listMyApplications(options: ClientOptions): Promise<MyApplication[]> {
  const token = await options.getToken();
  const { applications } = await call<{ applications: MyApplication[] }>(
    options,
    'GET',
    '/v1/applications/mine',
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return applications;
}

export async function withdrawApplication(
  options: ClientOptions,
  id: string,
  idempotencyKey = newIdempotencyKey(),
): Promise<JobApplication> {
  const token = await options.getToken();
  const { application } = await call<{ application: JobApplication }>(
    options,
    'POST',
    `/v1/applications/${encodeURIComponent(id)}/withdraw`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
  );
  return application;
}

/** POST /v1/applications/{id}/hire (C-06). Reuse the key when retrying the same hire. */
export async function hireApplication(
  options: ClientOptions,
  applicationId: string,
  idempotencyKey: string,
  returnTo?: CheckoutReturnTo,
): Promise<HireApplicationResponse> {
  const token = await options.getToken();
  return call<HireApplicationResponse>(
    options,
    'POST',
    `/v1/applications/${encodeURIComponent(applicationId)}/hire`,
    {
      ...(token && { Authorization: `Bearer ${token}` }),
      'Idempotency-Key': idempotencyKey,
    },
    returnTo && { return_to: returnTo },
  );
}

/** POST /v1/bookings/{id}/checkout (S-11). */
export async function resumeCheckout(
  options: ClientOptions,
  bookingId: string,
  idempotencyKey = newIdempotencyKey(),
  returnTo?: CheckoutReturnTo,
): Promise<BookingCheckoutResponse> {
  const token = await options.getToken();
  return call<BookingCheckoutResponse>(
    options,
    'POST',
    `/v1/bookings/${encodeURIComponent(bookingId)}/checkout`,
    {
      ...(token && { Authorization: `Bearer ${token}` }),
      'Idempotency-Key': idempotencyKey,
    },
    returnTo && { return_to: returnTo },
  );
}

export async function confirmBooking(
  options: ClientOptions, id: string, idempotencyKey = newIdempotencyKey(),
): Promise<Booking> {
  const token = await options.getToken();
  const { booking } = await call<BookingDetailResponse>(
    options, 'POST', `/v1/bookings/${encodeURIComponent(id)}/confirm`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
  );
  return booking;
}

export async function markDone(
  options: ClientOptions, id: string, idempotencyKey = newIdempotencyKey(),
): Promise<Booking> {
  const token = await options.getToken();
  const path = `/v1/bookings/${encodeURIComponent(id)}`;
  // Capture the snapshot before sending so a delayed receipt cannot replace a newer read.
  const snapshot = offlineSnapshot<BookingDetailResponse>(options.baseUrl, token ?? undefined, path);
  const result = await call<BookingDetailResponse>(
    options, 'POST', `${path}/mark-done`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
  );
  const booking = offlineWriteReceipt(result?.booking);
  snapshot?.write({ booking });
  return booking;
}

export async function uploadProofPhoto(
  options: ClientOptions, id: string, photo: PhotoBody, contentType: string,
  idempotencyKey = newIdempotencyKey(),
): Promise<BookingProofPhoto> {
  return uploadBookingPhoto<BookingProofPhoto>(options, id, 'proof-photos', photo, contentType, idempotencyKey);
}

export function uploadDisputePhoto(
  options: ClientOptions, id: string, photo: PhotoBody, contentType: string,
  idempotencyKey = newIdempotencyKey(),
): Promise<{ key: string }> {
  return uploadBookingPhoto(options, id, 'dispute-photos', photo, contentType, idempotencyKey);
}

async function uploadBookingPhoto<Result>(
  options: ClientOptions, id: string, path: 'proof-photos' | 'dispute-photos',
  photo: PhotoBody, contentType: string, idempotencyKey: string,
): Promise<Result> {
  const tooLarge = () => new ApiError(413, 'payload_too_large', path === 'proof-photos'
    ? 'The proof photo exceeds the size limit.' : 'The dispute photo exceeds the size limit.');
  if ('size' in photo && photo.size !== undefined && photo.size > PROFILE_PHOTO_MAX_BYTES)
    throw tooLarge();
  const bytes = 'arrayBuffer' in photo ? await photo.arrayBuffer() : photo;
  if (bytes.byteLength > PROFILE_PHOTO_MAX_BYTES) throw tooLarge();
  const token = await options.getToken();
  return call<Result>(
    options, 'POST', `/v1/bookings/${encodeURIComponent(id)}/${path}`,
    {
      ...(token && { Authorization: `Bearer ${token}` }),
      'Content-Type': contentType,
      'Idempotency-Key': idempotencyKey,
    },
    undefined, bytes,
  );
}

async function callBlock(options: ClientOptions, method: 'GET' | 'PUT' | 'DELETE', userId: string, key?: string) {
  const token = await options.getToken();
  return call<{ blocked: boolean }>(options, method, `/v1/blocks/${encodeURIComponent(userId)}`, {
    ...(token && { Authorization: `Bearer ${token}` }),
    ...(key !== undefined && { 'Idempotency-Key': key }),
  });
}

export function getBlock(options: ClientOptions, userId: string) {
  return callBlock(options, 'GET', userId);
}

export function blockUser(options: ClientOptions, userId: string, idempotencyKey = newIdempotencyKey()) {
  return callBlock(options, 'PUT', userId, idempotencyKey);
}

export function unblockUser(options: ClientOptions, userId: string, idempotencyKey = newIdempotencyKey()) {
  return callBlock(options, 'DELETE', userId, idempotencyKey);
}

export async function createReport(
  options: ClientOptions, input: CreateReportInput, idempotencyKey = newIdempotencyKey(),
): Promise<OpenReport> {
  const token = await options.getToken();
  const { report } = await call<{ report: OpenReport }>(
    options, 'POST', '/v1/reports',
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey }, input,
  );
  return report;
}

export async function raiseDispute(
  options: ClientOptions, id: string, input: { reason: string; photos?: string[] },
  idempotencyKey = newIdempotencyKey(),
): Promise<RaiseDisputeResponse['dispute']> {
  const token = await options.getToken();
  const { dispute } = await call<RaiseDisputeResponse>(
    options, 'POST', `/v1/bookings/${encodeURIComponent(id)}/dispute`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey }, input,
  );
  return dispute;
}

export async function submitBookingReview(
  options: ClientOptions, id: string, input: BookingReviewInput, idempotencyKey = newIdempotencyKey(),
): Promise<BookingReview> {
  const token = await options.getToken();
  const { review } = await call<{ review: BookingReview }>(
    options, 'POST', `/v1/bookings/${encodeURIComponent(id)}/review`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    input,
  );
  return review;
}

export async function getBooking(options: ClientOptions, id: string): Promise<Booking> {
  const token = await options.getToken();
  const result = await call<BookingDetailResponse>(
    options,
    'GET',
    `/v1/bookings/${encodeURIComponent(id)}`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.booking;
}

export async function getCancellationQuote(options: ClientOptions, id: string): Promise<BookingCancellationQuoteResponse['quote']> {
  const token = await options.getToken();
  const { quote } = await call<BookingCancellationQuoteResponse>(
    options, 'GET', `/v1/bookings/${encodeURIComponent(id)}/cancellation-quote`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return quote;
}

/**
 * Confirm a cancellation with the refund the user was shown. Reuse the key to retry the same quote.
 * A 409 `quote_changed` error carries the current quote in `details.quote`.
 */
export async function cancelBooking(
  options: ClientOptions, id: string, refundCents: number, idempotencyKey = newIdempotencyKey(),
): Promise<BookingCancelResponse> {
  const token = await options.getToken();
  return call<BookingCancelResponse>(
    options, 'POST', `/v1/bookings/${encodeURIComponent(id)}/cancel`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    { refund_cents: refundCents },
  );
}

export async function listBookings(options: ClientOptions): Promise<BookingListResponse['bookings']> {
  const token = await options.getToken();
  const result = await call<BookingListResponse>(
    options, 'GET', '/v1/bookings', token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.bookings;
}

export async function getEarnings(options: ClientOptions): Promise<EarningsResponse> {
  const token = await options.getToken();
  return call<EarningsResponse>(options, 'GET', '/v1/me/earnings', token ? { Authorization: `Bearer ${token}` } : {});
}

/** GET /v1/me/payments (C-10). */
export async function listPayments(options: ClientOptions): Promise<PaymentItem[]> {
  const token = await options.getToken();
  const result = await call<PaymentsResponse>(
    options, 'GET', '/v1/me/payments', token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.payments;
}

/** GET /v1/me/payments/{id}/receipt (C-10). */
export async function getPaymentReceipt(options: ClientOptions, id: string): Promise<PaymentReceipt> {
  const token = await options.getToken();
  const result = await call<PaymentReceiptResponse>(
    options, 'GET', `/v1/me/payments/${encodeURIComponent(id)}/receipt`, token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.receipt;
}

export interface PaymentWaitSnapshot {
  booking?: Booking;
  offline?: boolean;
  timedOut?: boolean;
  error?: ApiError;
}

// The client is also built without DOM or Node types. Both app runtimes supply these timers.
const timers = globalThis as unknown as {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

/** Refresh the displayed payment time when the remaining whole minutes change. */
export function watchPaymentWindow(deadline: string, tick: () => void): () => void {
  const end = Date.parse(deadline);
  let timer: unknown;
  function schedule() {
    const remaining = end - Date.now();
    if (remaining > 0) {
      timer = timers.setTimeout(() => {
        tick();
        schedule();
      }, remaining % 60_000 || 60_000);
    }
  }
  if (end <= Date.now()) tick();
  else schedule();
  return () => timers.clearTimeout(timer);
}

/** Poll without overlapping requests. Call the returned function when leaving the screen. */
export function pollBooking(
  load: () => Promise<Booking>,
  update: (snapshot: PaymentWaitSnapshot) => void,
): () => void {
  let active = true;
  let next: unknown;
  let snapshot: PaymentWaitSnapshot = {};
  const deadline = timers.setTimeout(() => {
    stop();
    update({ ...snapshot, timedOut: true });
  }, PAYMENT_WAIT.timeoutMs);

  function stop() {
    active = false;
    timers.clearTimeout(next);
    timers.clearTimeout(deadline);
  }

  async function poll() {
    try {
      const booking = await load();
      if (!active) return;
      snapshot = { booking };
      update(snapshot);
      if (paymentWaitState(booking.status, false) !== 'waiting') {
        stop();
        return;
      }
    } catch (failure) {
      if (!active) return;
      if (failure instanceof ApiError && failure.code === 'network_error') {
        snapshot = { ...snapshot, offline: true };
        update(snapshot);
      } else {
        stop();
        update({
          ...snapshot,
          offline: false,
          error: failure instanceof ApiError ? failure : new ApiError(0, 'unknown', ''),
        });
        return;
      }
    }
    next = timers.setTimeout(() => void poll(), PAYMENT_WAIT.pollMs);
  }

  void poll();
  return stop;
}

export async function getHirePreview(
  options: ClientOptions,
  jobId: string,
  applicationId: string,
): Promise<HirePreview> {
  const [job, applicants] = await Promise.all([
    getJob(options, jobId),
    getJobApplicants(options, jobId),
  ]);
  const application = applicants.find(({ application_id }) => application_id === applicationId);
  if (!application) throw new ApiError(404, 'not_found', 'Application not found.');
  if (job.status !== 'open' || application.status !== 'pending') {
    throw new ApiError(409, 'invalid_state', 'This application can no longer be hired.');
  }
  return { price_cents: job.price_cents, currency: job.currency, worker: application.worker };
}

export async function listMyJobs(options: ClientOptions): Promise<JobSummary[]> {
  const token = await options.getToken();
  const result = await call<{ jobs: JobSummary[] }>(
    options,
    'GET',
    '/v1/jobs',
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.jobs;
}

type BrowseJobQuery = JobInput['location'] & OpenJobsFilters & { q?: string; cursor?: string; limit?: number };

export function browseOpenJobs(options: ClientOptions, query: BrowseJobQuery & { view: 'card' }): Promise<OpenJobsPage<OpenJobCard>>;
export function browseOpenJobs(options: ClientOptions, query: BrowseJobQuery): Promise<OpenJobsPage>;
export async function browseOpenJobs(
  options: ClientOptions,
  {
    lat,
    lng,
    q,
    cursor,
    limit,
    category_id,
    max_distance_km,
    starts_after,
    starts_before,
    min_price_cents,
    view,
  }: BrowseJobQuery & { view?: 'card' },
): Promise<OpenJobsPage<OpenJobCard>> {
  const token = await options.getToken();
  const params = [`lat=${lat}`, `lng=${lng}`];
  for (const [key, value] of Object.entries({
    q,
    cursor,
    limit,
    category_id,
    max_distance_km,
    starts_after,
    starts_before,
    min_price_cents,
    view,
  })) {
    if (value !== undefined) params.push(`${key}=${encodeURIComponent(value)}`);
  }
  return call<OpenJobsPage<OpenJobCard>>(
    options,
    'GET',
    `/v1/jobs/open?${params.join('&')}`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
}

async function offlineWithoutLocation(options: ClientOptions) {
  // Preserve the location error when GPS permissions fail on a working connection.
  if (browserOffline()) return true;
  await getMe({ ...options, liveOnly: true }).catch(() => {});
  return apiUnreachable();
}

const BROWSE_SNAPSHOT = '/v1/jobs/open?view=card';

/** Last displayed Browse cards, independent of the device's GPS or search terms. */
export async function browseJobsFeed(
  options: ClientOptions,
  location: JobInput['location'] | null,
  filters: OpenJobsFilters & { q?: string },
  previous?: OpenJobsPage<OpenJobCard>,
): Promise<OpenJobsPage<OpenJobCard> | undefined> {
  const token = await options.getToken();
  const snapshot = offlineSnapshot<OpenJobsPage<OpenJobCard>>(options.baseUrl, token ?? undefined, BROWSE_SNAPSHOT);
  const cachedPage = () => {
    const saved = options.liveOnly ? undefined : snapshot?.read();
    return saved && { ...saved, next_cursor: null };
  };
  if (!location) {
    if (!await offlineWithoutLocation(options)) return;
    const cached = cachedPage();
    if (cached) return cached;
    throw new ApiError(0, 'network_error', 'Could not reach the server.');
  }
  try {
    const page = await browseOpenJobs(options, {
      ...location, ...filters, cursor: previous?.next_cursor ?? undefined, view: 'card',
    });
    const jobs = [...(previous?.jobs ?? []), ...page.jobs];
    const merged = { ...page, jobs: Array.from(new Map(jobs.map((job) => [job.id, job])).values()) };
    snapshot?.write(merged);
    return merged;
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'network_error') {
        const cached = cachedPage();
        if (cached) return cached;
      }
      if ([403, 404].includes(error.status)) snapshot?.forget();
    }
    throw error;
  }
}

export function getRecommendedJobs(options: ClientOptions, view: 'card'): Promise<RecommendedJobCard[]>;
export function getRecommendedJobs(options: ClientOptions): Promise<RecommendedJob[]>;
export async function getRecommendedJobs(options: ClientOptions, view?: 'card'): Promise<RecommendedJobCard[]> {
  const token = await options.getToken();
  const result = await call<{ jobs: RecommendedJobCard[] }>(
    options,
    'GET',
    view === 'card' ? '/v1/recommendations/jobs?view=card' : '/v1/recommendations/jobs',
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.jobs;
}

export function getOpenJob(options: ClientOptions, id: string, location: JobInput['location']): Promise<OpenJobDetail>;
export function getOpenJob(options: ClientOptions, id: string, location: JobInput['location'] | null): Promise<OpenJobDetail | undefined>;
export async function getOpenJob(
  options: ClientOptions,
  id: string,
  location: JobInput['location'] | null,
): Promise<OpenJobDetail | undefined> {
  const token = await options.getToken();
  const path = `/v1/jobs/open/${encodeURIComponent(id)}`;
  if (!location) {
    if (!await offlineWithoutLocation(options)) return;
    const cached = options.liveOnly ? undefined
      : offlineSnapshot<{ job: OpenJobDetail }>(options.baseUrl, token ?? undefined, path)?.read();
    if (cached) return cached.job;
    throw new ApiError(0, 'network_error', 'Could not reach the server.');
  }
  const { lat, lng } = location;
  const result = await call<{ job: OpenJobDetail }>(
    options,
    'GET',
    `${path}?lat=${lat}&lng=${lng}`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.job;
}

export async function getJob(options: ClientOptions, id: string): Promise<JobDetail> {
  const token = await options.getToken();
  return call<JobDetail>(
    options,
    'GET',
    `/v1/jobs/${encodeURIComponent(id)}`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
}

export async function getJobApplicants(
  options: ClientOptions,
  id: string,
): Promise<JobApplicant[]> {
  const token = await options.getToken();
  const result = await call<{ applicants: JobApplicant[] }>(
    options,
    'GET',
    `/v1/jobs/${encodeURIComponent(id)}/applicants`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.applicants;
}

export async function setShortlisted(
  options: ClientOptions,
  applicationId: string,
  shortlisted: boolean,
  idempotencyKey = newIdempotencyKey(),
): Promise<{ id: string; shortlisted: boolean }> {
  const token = await options.getToken();
  const { application } = await call<{ application: { id: string; shortlisted: boolean } }>(
    options,
    'POST',
    `/v1/applications/${encodeURIComponent(applicationId)}/shortlist`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    { shortlisted },
  );
  return application;
}

export async function rejectApplication(
  options: ClientOptions,
  applicationId: string,
  idempotencyKey = newIdempotencyKey(),
): Promise<{ id: string; status: 'rejected' }> {
  const token = await options.getToken();
  const { application } = await call<{ application: { id: string; status: 'rejected' } }>(
    options,
    'POST',
    `/v1/applications/${encodeURIComponent(applicationId)}/reject`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    {},
  );
  return application;
}

/** A worker's public profile: first name, photo, badge and offerings only. */
export async function getWorkerProfile(options: ClientOptions, id: string): Promise<WorkerProfile> {
  const token = await options.getToken();
  const result = await call<{ profile: WorkerProfile }>(
    options,
    'GET',
    `/v1/workers/${encodeURIComponent(id)}/profile`,
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.profile;
}

/** Pass the same key when retrying the same edit. */
export async function updateJob(
  options: ClientOptions,
  id: string,
  input: JobUpdate,
  idempotencyKey: string,
): Promise<Job> {
  const token = await options.getToken();
  return call<Job>(
    options,
    'PATCH',
    `/v1/jobs/${encodeURIComponent(id)}`,
    {
      ...(token && { Authorization: `Bearer ${token}` }),
      'Idempotency-Key': idempotencyKey,
    },
    input,
  );
}

/** Pass the same key when retrying the same cancellation. */
export async function cancelJob(
  options: ClientOptions,
  id: string,
  idempotencyKey: string,
): Promise<Job> {
  const token = await options.getToken();
  return call<Job>(options, 'POST', `/v1/jobs/${encodeURIComponent(id)}/cancel`, {
    ...(token && { Authorization: `Bearer ${token}` }),
    'Idempotency-Key': idempotencyKey,
  });
}

/** GET /v1/me/offerings: the worker's own categories, for W-10 and W-11. */
export async function listMyOfferings(options: ClientOptions): Promise<OfferingWithMedia[]> {
  const token = await options.getToken();
  const result = await call<{ offerings: OfferingWithMedia[] }>(
    options,
    'GET',
    '/v1/me/offerings',
    token ? { Authorization: `Bearer ${token}` } : {},
  );
  return result.offerings;
}

/** PUT /v1/me/offerings/{categoryId}: creates or replaces the offering. Reuse the key when retrying the same save. */
export async function saveOffering(
  options: ClientOptions,
  categoryId: string,
  input: OfferingInput,
  idempotencyKey: string,
): Promise<Offering> {
  const token = await options.getToken();
  const result = await call<{ offering: Offering }>(
    options,
    'PUT',
    `/v1/me/offerings/${encodeURIComponent(categoryId)}`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
    input,
  );
  return result.offering;
}

/** Reuse the key when retrying the same upload. */
export async function uploadOfferingMedia(
  options: ClientOptions,
  categoryId: string,
  file: PhotoBody,
  contentType: string,
  idempotencyKey = newIdempotencyKey(),
): Promise<OfferingMedia> {
  const token = await options.getToken();
  const bytes = 'arrayBuffer' in file ? await file.arrayBuffer() : file;
  const result = await call<{ media: OfferingMedia }>(
    options,
    'POST',
    `/v1/me/offerings/${encodeURIComponent(categoryId)}/media`,
    {
      ...(token && { Authorization: `Bearer ${token}` }),
      'Content-Type': contentType,
      'Idempotency-Key': idempotencyKey,
    },
    undefined,
    bytes,
  );
  return result.media;
}

export async function deleteOfferingMedia(
  options: ClientOptions,
  categoryId: string,
  mediaId: string,
  idempotencyKey = newIdempotencyKey(),
): Promise<void> {
  const token = await options.getToken();
  await call(
    options,
    'DELETE',
    `/v1/me/offerings/${encodeURIComponent(categoryId)}/media/${encodeURIComponent(mediaId)}`,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey },
  );
}

export async function listThreads(options: ClientOptions): Promise<ChatThreadSummary[]> {
  const token = await options.getToken();
  const { threads } = await call<{ threads: ChatThreadSummary[] }>(
    options, 'GET', '/v1/threads', token ? { Authorization: `Bearer ${token}` } : {},
  );
  return threads;
}

export async function listMessages(options: ClientOptions, applicationId: string, after?: string): Promise<ChatMessages> {
  const token = await options.getToken();
  const query = after === undefined ? '' : `?after=${encodeURIComponent(after)}`;
  return call<ChatMessages>(options, 'GET', `/v1/threads/${encodeURIComponent(applicationId)}/messages${query}`,
    token ? { Authorization: `Bearer ${token}` } : {});
}

export async function sendMessage(
  options: ClientOptions, applicationId: string, body: string, key = newIdempotencyKey(),
): Promise<ChatMessage> {
  const token = await options.getToken();
  const path = `/v1/threads/${encodeURIComponent(applicationId)}/messages`;
  // Keep receipts alongside the GET pages so sends cannot replace live reads or change their cursors.
  const receipts = chatReceipts(options.baseUrl, token ?? undefined, path);
  const result = await call<{ message: ChatMessage }>(
    options, 'POST', path,
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': key }, { body },
  );
  const message = offlineWriteReceipt(result?.message);
  receipts?.update((saved = []) => saved.some((item) => item.id === message.id) ? saved : [...saved, message]);
  return message;
}

/** Replay just the three offline actions via their ordinary authenticated API calls. */
export function createApiOfflineQueue(
  options: ClientOptions, scope: string, storage: OfflineQueueStorage,
  offline = () => browserOffline() || apiUnreachable(),
): OfflineQueue {
  return createOfflineQueue({
    storage, scope, offline,
    async send(action) {
      const { kind, key, target } = action;
      switch (kind) {
        case 'apply': {
          const application = await applyToJob(options, target, { note: action.note }, key);
          return { kind, key, target, applicationId: application.id };
        }
        case 'sendMessage':
          return { kind, key, target, message: await sendMessage(options, target, action.body, key) };
        case 'markDone':
          return { kind, key, target, booking: await markDone(options, target, key) };
      }
    },
    failure: (error) => error instanceof ApiError
      ? { status: error.status, code: error.code, reason: typeof error.details?.reason === 'string' ? error.details.reason : undefined }
      : { status: 0, code: 'unknown' },
    unavailable: () => new ApiError(0, 'offline_queue_unavailable', 'Could not save the action on this device.'),
  });
}

export async function listNotifications(options: ClientOptions, before?: string): Promise<NotificationsPage> {
  const token = await options.getToken();
  const query = before === undefined ? '' : `?before=${encodeURIComponent(before)}`;
  return call<NotificationsPage>(options, 'GET', `/v1/notifications${query}`, token ? { Authorization: `Bearer ${token}` } : {});
}

export async function markNotificationsRead(
  options: ClientOptions, input: MarkNotificationsRead, idempotencyKey = newIdempotencyKey(),
): Promise<void> {
  const token = await options.getToken();
  await call(options, 'POST', '/v1/notifications/read',
    { ...(token && { Authorization: `Bearer ${token}` }), 'Idempotency-Key': idempotencyKey }, input);
}

export function openChatThread(
  options: ClientOptions, applicationId: string, update: (state: ChatThreadState) => void, queue?: OfflineQueue,
) {
  return createChatThread({
    identify: async () => (await getMe(options)).id,
    list: (after) => listMessages(options, applicationId, after),
    send: (body, key) => {
      const send = () => sendMessage(options, applicationId, body, key);
      return queue ? queue.submit({ kind: 'sendMessage', target: applicationId, body, key }, send) : send();
    },
    newKey: newIdempotencyKey,
    errorCode: (error) => error instanceof ApiError ? error.code : 'unknown',
    update,
  });
}

export async function submitSupportRequest(
  options: ClientOptions, input: CreateSupportRequest, idempotencyKey: string,
): Promise<SupportRequestResponse> {
  return call(options, 'POST', '/v1/support-requests',
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, input);
}

export async function listMySupportRequests(options: ClientOptions): Promise<SupportRequestsResponse> {
  return call(options, 'GET', '/v1/support-requests/mine', await staffHeaders(options));
}

export async function listSupportRequests(options: ClientOptions): Promise<SupportRequestsResponse> {
  return call(options, 'GET', '/v1/admin/support-requests', await staffHeaders(options));
}

export async function closeSupportRequest(
  options: ClientOptions, id: string, idempotencyKey: string,
): Promise<SupportRequestResponse> {
  return call(options, 'POST', `/v1/admin/support-requests/${encodeURIComponent(id)}/close`,
    { ...(await staffHeaders(options)), 'Idempotency-Key': idempotencyKey }, {});
}
