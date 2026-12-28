import { hasPhoneIn, requirePhone } from '../accounts/phone-gate';
import { requireVerifiedEmail, verifyEmailIn } from '../accounts/email-gate';
import { feeCents, isBookingDisputable, PROOF_PHOTO_MAX_COUNT, type Booking, type BookingDispute, type BookingListItem, type BookingReview } from '@jeeker/shared';

import { isBlockedBetween } from '../blocks/block.repository.postgres';
import { DbError, type Db, type Tx } from '../db';
import { insertNotice } from '../notifications/notification.repository.postgres';
import { emitNotices, type Notice, type NoticeSink } from '../notifications/notification.repository';
import {
  bookingPrivateDetails,
  bookingReadAmounts,
  unpaidBooking,
  type BookingRecord,
  type BookingRepository,
  type CancellationRecord,
  type CompletionError,
  type DisputeError,
  type HireApplication,
  type HireResult,
  type ProofUpload,
  type StoredProofPhoto,
  type ReviewResult,
} from './booking.repository';

type ApplicationRow = Omit<HireApplication, 'priceCents'> & { priceCents: string; title: string };

type BookingListRow = Pick<Booking, 'id' | 'status' | 'currency'> & {
  client_id: string;
  worker_id: string;
  price_cents: string;
  fee_cents: string;
  title: string | null;
  starts_at: Date;
  first_name: string | null;
};

type BookingRow = BookingListRow & Pick<Booking, 'job_id'> & {
  application_id: string;
  original_starts_at: Date;
  area: string | null;
  address: string | null;
  phone: string | null;
  expires_at: Date | null;
  funded_at: Date | null;
  marked_done_at: Date | null;
  auto_release_at: Date | null;
  review_window_ends_at: Date | null;
  payout_status: Booking['payout_status'] | null;
  dispute: Booking['dispute'];
};

type ReviewRow = Omit<BookingReview, 'created_at'> & { created_at: Date };

function toReview({ created_at, ...review }: ReviewRow): BookingReview {
  return { ...review, created_at: created_at.toISOString() };
}

// The guard keeps the starts equal while the booking is live. After it ends, the job may move.
const listColumns = `b.id, b.client_id, b.worker_id, b.status, b.price_cents, b.fee_cents, b.currency,
  j.title, b.original_starts_at as starts_at, u.first_name`;

// A worker can still see their booking when RLS hides a closed job or the other user's name.
const bookingSource = `from public.bookings b
  left join public.jobs j on j.id = b.job_id
  left join public.users u on u.id = case when b.client_id = $1 then b.worker_id else b.client_id end
  where $1 in (b.client_id, b.worker_id)
    and ($1 = b.client_id or not (
      b.status = 'cancelled' and b.funded_at is null and b.expires_at is not null and b.expires_at <= now()
    ))`;

function toListItem(row: BookingListRow, userId: string): BookingListItem {
  const price = Number(row.price_cents);
  const fee = Number(row.fee_cents);
  return {
    id: row.id,
    ...bookingReadAmounts(row.client_id === userId ? 'client' : 'worker', fee, price + fee),
    status: row.status,
    price_cents: price,
    currency: row.currency,
    job: { title: row.title, starts_at: row.starts_at.toISOString() },
    other_party: { first_name: row.first_name },
  };
}

export class PostgresBookingRepository implements BookingRepository {
  constructor(private readonly db: Db, private readonly onNotice?: NoticeSink) {}

  find(userId: string, id: string): Promise<BookingRecord | null> {
    return this.db.asUser(userId, (tx) => this.read(tx, userId, id));
  }

  findForCheckout(userId: string, id: string, requireWorker = false) {
    return this.db.asUser(userId, async (tx) => {
      const record = await this.read(tx, userId, id);
      if (record?.clientId !== userId) return record;
      const refusal = await requireVerifiedEmail(verifyEmailIn(tx), userId, requireWorker ? record.workerId : undefined);
      return refusal ?? await requirePhone(hasPhoneIn(tx), userId, record.workerId) ?? record;
    });
  }

  private async read(tx: Tx, userId: string, id: string): Promise<BookingRecord | null> {
    const { rows: [row] } = await tx.query<BookingRow>(
      `select ${listColumns}, b.job_id, b.application_id, b.original_starts_at, b.expires_at, b.funded_at, b.marked_done_at, b.auto_release_at, b.review_window_ends_at, j.area, public.booking_contact_phone(b.id) as phone,
              (select address from public.job_private_location(b.job_id)) as address,
              case when b.worker_id = $1 and b.status = 'completed' then public.booking_payout_status(b.id) end as payout_status,
              (select jsonb_build_object('reason', d.reason, 'raised_by', d.raised_by,
                        'created_at', d.created_at, 'status', d.status)
                 from public.disputes d where d.booking_id = b.id) as dispute
         ${bookingSource} and b.id = $2`,
      [userId, id],
    );
    if (!row) return null;
    const { rows: photos } = await tx.query<StoredProofPhoto>(
      `select id, object_path as "objectPath" from public.booking_proof_photos
       where booking_id = $1 order by created_at, id`,
      [id],
    );
    const mineAndTheirs = row.status === 'completed' ? await tx.query<ReviewRow & { mine: boolean }>(
      `select id, stars, comment, visible, created_at, author_id = $1 as mine
       from public.reviews where booking_id = $2 and (author_id = $1 or visible)`,
      [userId, id],
    ) : { rows: [] };
    const review: Booking['review'] = {
      mine: null, theirs: null, window_ends_at: row.review_window_ends_at?.toISOString() ?? null,
    };
    for (const { mine, ...entry } of mineAndTheirs.rows) {
      review[mine ? 'mine' : 'theirs'] = toReview(entry);
    }
    const item = toListItem(row, userId);
    const funded_at = row.funded_at?.toISOString() ?? null;
    return {
      clientId: row.client_id,
      workerId: row.worker_id,
      photos,
      booking: {
        ...item,
        job_id: row.job_id,
        application_id: row.application_id,
        original_starts_at: row.original_starts_at.toISOString(),
        expires_at: row.expires_at?.toISOString() ?? null,
        funded_at,
        marked_done_at: row.marked_done_at?.toISOString() ?? null,
        auto_release_at: row.auto_release_at?.toISOString() ?? null,
        proof_photos: [],
        dispute: row.dispute && { ...row.dispute, created_at: new Date(row.dispute.created_at).toISOString() },
        review,
        ...(row.payout_status && { payout_status: row.payout_status }),
        ...bookingPrivateDetails(
          { status: row.status, funded_at }, item.role, { ...item.job, area: row.area, address: row.address },
          row.first_name, row.phone,
        ),
        other_party: {
          ...item.other_party,
          id: item.role === 'client' ? row.worker_id : row.client_id,
        },
      },
    };
  }

  async raiseDispute(userId: string, id: string, reason: string, photos: string[]): Promise<BookingDispute | DisputeError> {
    return this.db.asUser(userId, async (tx) => {
      const { rows: [booking] } = await tx.query<Pick<Booking, 'status'>>(
        `select status from public.bookings
         where id = $1 and $2 in (client_id, worker_id) for update`,
        [id, userId],
      );
      if (!booking) return 'not_found';
      const { rowCount } = await tx.query('select 1 from public.disputes where booking_id = $1', [id]);
      if (rowCount) return 'already_disputed';
      if (!isBookingDisputable(booking.status)) return 'not_disputable';
      const { rows: [dispute] } = await tx.query<Omit<BookingDispute, 'created_at'> & { created_at: Date }>(
        `insert into public.disputes (booking_id, raised_by, reason, evidence)
         values ($1, $2, $3, $4) returning id, booking_id, raised_by, reason, evidence as photos, status, created_at`,
        [id, userId, reason, JSON.stringify(photos)],
      );
      return { ...dispute!, created_at: dispute!.created_at.toISOString() };
    });
  }

  findCancellation(userId: string, id: string): Promise<CancellationRecord | null> {
    return this.db.asUser(userId, async (tx) => {
      const { rows: [booking] } = await tx.query<Pick<BookingListRow,
        'client_id' | 'worker_id' | 'status' | 'price_cents' | 'fee_cents' | 'currency'
      > & Pick<BookingRow, 'original_starts_at' | 'funded_at'>>(
        `select client_id, worker_id, status, price_cents, fee_cents, currency, original_starts_at, funded_at
           from public.bookings where id = $1 and $2 in (client_id, worker_id)`,
        [id, userId],
      );
      if (!booking) return null;
      return {
        clientId: booking.client_id, workerId: booking.worker_id, status: booking.status,
        startsAt: booking.original_starts_at.getTime(), fundedAt: booking.funded_at?.getTime() ?? null,
        priceCents: Number(booking.price_cents), feeCents: Number(booking.fee_cents), currency: booking.currency,
      };
    });
  }

  async submitReview(userId: string, id: string, stars: number, comment: string | null): Promise<ReviewResult> {
    try {
      return await this.db.asUser(userId, async (tx) => {
        const { rows: [review] } = await tx.query<ReviewRow>(
          'select id, stars, comment, visible, created_at from public.submit_review($1, $2, $3)',
          [id, stars, comment],
        );
        return toReview(review!);
      });
    } catch (error) {
      if (error instanceof DbError) {
        if (error.code === 'P1901') return 'not_found';
        if (error.code === 'P1902') return 'not_reviewable';
        if (error.code === 'P1903') return 'already_reviewed';
        if (error.code === '42501') return 'permission_denied';
      }
      throw error;
    }
  }

  async markDone(userId: string, id: string): Promise<{ id: string } | 'invalid_state'> {
    try {
      return await this.db.asUser(userId, async (tx) => {
        const { rows: [updated] } = await tx.query<{ id: string }>(
          `update public.bookings set status = 'marked_done', marked_done_at = now()
           where id = $1 and worker_id = $2 and status = 'funded' returning id`,
          [id, userId],
        );
        return updated ?? 'invalid_state';
      });
    } catch (error) {
      if (error instanceof DbError && (error.code === '42501' || error.code === '40001'))
        return 'invalid_state';
      throw error;
    }
  }

  checkProofUpload(userId: string, id: string): Promise<CompletionError | null> {
    return this.db.asUser(userId, async (tx) => {
      const { rows: [booking] } = await tx.query<{
        worker_id: string;
        status: Booking['status'];
        photos_full: boolean;
      }>(
        `select b.worker_id, b.status,
                (select count(*) >= $3 from public.booking_proof_photos p where p.booking_id = b.id) as photos_full
           from public.bookings b
          where b.id = $1 and $2 in (b.client_id, b.worker_id)`,
        [id, userId, PROOF_PHOTO_MAX_COUNT],
      );
      if (!booking) return 'not_found';
      if (booking.worker_id !== userId) return 'forbidden';
      if (booking.status !== 'funded') return 'invalid_state';
      return booking.photos_full ? 'photo_limit' : null;
    });
  }

  async addProofPhoto(userId: string, id: string, photo: ProofUpload, store?: () => Promise<void>) {
    try {
      return await this.db.asUser(userId, async (tx) => {
        // The account fence spans storage. The insert alone locks the booking row.
        await store?.();
        const { rows: [stored] } = await tx.query<StoredProofPhoto>(
          `insert into public.booking_proof_photos (booking_id, uploaded_by, object_path, content_type, size_bytes)
           values ($1, $2, $3, $4, $5) returning id, object_path as "objectPath"`,
          [id, userId, photo.objectPath, photo.contentType, photo.sizeBytes],
        );
        return stored!;
      });
    } catch (error) {
      if (error instanceof DbError) {
        if (error.constraint === 'booking_proof_photos_limit') return 'photo_limit';
        if (error.code === '42501' || error.code === '40001') return 'invalid_state';
      }
      throw error;
    }
  }

  storeDisputePhoto(userId: string, store: () => Promise<void>) {
    return this.db.asUser(userId, store);
  }

  async list(userId: string): Promise<BookingListItem[]> {
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<BookingListRow>(
        `select ${listColumns} ${bookingSource} order by starts_at desc, b.id`,
        [userId],
      );
      return rows.map((row) => toListItem(row, userId));
    });
  }

  async hire(clientId: string, applicationId: string): Promise<HireResult> {
    const notices: Notice[] = [];
    try {
      const result = await this.db.asUser(clientId, async (tx): Promise<HireResult> => {
        const {
          rows: [application],
        } = await tx.query<ApplicationRow>(
          `select a.id as "applicationId", j.id as "jobId", j.client_id as "clientId", a.worker_id as "workerId",
                  j.status as "jobStatus", a.status as "applicationStatus", j.price_cents as "priceCents",
                  j.currency, j.starts_at::text as "startsAt", j.title as "title"
             from public.applications a join public.jobs j on j.id = a.job_id
            where a.id = $1`,
          [applicationId],
        );
        if (!application) return 'not_found';
        if (application.clientId !== clientId) return 'forbidden';
        if (await isBlockedBetween(tx, clientId, application.workerId)) return 'blocked';
        if (application.jobStatus !== 'open' || application.applicationStatus !== 'pending')
          return 'invalid_state';

        const refusal = await requireVerifiedEmail(verifyEmailIn(tx), clientId, application.workerId);
        if (refusal) return refusal;
        const phoneRefusal = await requirePhone(hasPhoneIn(tx), clientId, application.workerId);
        if (phoneRefusal) return phoneRefusal;
        const price = Number(application.priceCents);
        const fee = feeCents(price);
        // Pass the original timestamp through SQL without losing its PostgreSQL microseconds in a JS Date.
        const {
          rows: [booking],
        } = await tx.query<{ id: string; expires_at: Date }>(
          `insert into public.bookings
             (job_id, application_id, client_id, worker_id, price_cents, fee_cents, currency, original_starts_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8)
           returning id, expires_at`,
          [
            application.jobId,
            applicationId,
            clientId,
            application.workerId,
            price,
            fee,
            application.currency,
            application.startsAt,
          ],
        );
        // Same transaction as the booking: the worker is told only about a hire that was saved.
        const notice: Notice = {
          userId: application.workerId, kind: 'hire', path: `/bookings/${booking!.id}`, params: { job_title: application.title },
        };
        if (await insertNotice(tx, notice)) notices.push(notice);
        return unpaidBooking(booking!.id, application.jobId, price, fee, application.currency, booking!.expires_at.toISOString());
      });
      await emitNotices(this.onNotice, notices);
      return result;
    } catch (error) {
      // asUser rolls back before a failed insert or concurrent write is turned into an API conflict.
      if (
        error instanceof DbError &&
        (error.code === '23505' || error.code === '42501' || error.code === '40001')
      ) {
        return 'invalid_state';
      }
      throw error;
    }
  }
}
