import { OFFERING_MEDIA_MAX_ITEMS, type Offering, type OfferingMedia } from '@jeeker/shared';

import type { Db } from '../db';
import { normalizeAvailability } from './offering.input';
import type { OfferingMediaAdd, OfferingMediaRow, OfferingRepository, OfferingSave } from './offering.repository';

interface Row extends Omit<Offering, 'rate_cents' | 'rating_avg' | 'base_location' | 'availability'> {
  rate_cents: string | null;
  rating_avg: string | null;
  availability: unknown;
  lat: number;
  lng: number;
}

// The exact base comes from own_offering_bases(): the API role cannot select it from the table.
const select = `select o.id, o.category_id, c.name as category_name, o.rate_cents, o.currency,
    ST_Y(b.base_location::geometry) as lat, ST_X(b.base_location::geometry) as lng,
    o.max_distance_km, o.availability, o.is_active, o.jobs_completed, o.rating_avg
  from public.offerings o join public.categories c on c.id = o.category_id
  join public.own_offering_bases() b on b.offering_id = o.id`;

function toOffering({ rate_cents, rating_avg, lat, lng, availability, ...row }: Row): Offering {
  return {
    ...row,
    rate_cents: rate_cents === null ? null : Number(rate_cents),
    rating_avg: rating_avg === null ? null : Number(rating_avg),
    base_location: { lat, lng },
    availability: normalizeAvailability(availability),
  };
}

export class PostgresOfferingRepository implements OfferingRepository {
  constructor(private readonly db: Db) {}

  list(workerId: string) {
    return this.db.asUser(workerId, async (tx) => {
      const { rows } = await tx.query<Row>(`${select} where o.worker_id = $1 order by c.name`, [
        workerId,
      ]);
      return rows.map(toOffering);
    });
  }

  findOfferingId(workerId: string, categoryId: string) {
    return this.db.asUser(workerId, async (tx) => {
      const { rows: [row] } = await tx.query<{ id: string }>(
        'select id from public.offerings where worker_id = $1 and category_id = $2',
        [workerId, categoryId],
      );
      return row?.id;
    });
  }

  listMedia(viewerId: string, workerId: string, activeOnly: boolean) {
    return this.db.asUser(viewerId, async (tx) => {
      const { rows } = await tx.query<OfferingMediaRow>(
        `select m.id, m.kind, m.file_path, o.category_id
         from public.offering_media m join public.offerings o on o.id = m.offering_id
         where o.worker_id = $1 and (not $2::boolean or o.is_active)
         order by m.created_at, m.id`,
        [workerId, activeOnly],
      );
      return rows;
    });
  }

  addMedia(workerId: string, offeringId: string, kind: OfferingMedia['kind'], store: () => Promise<string>) {
    return this.db.asUser(workerId, async (tx): Promise<OfferingMediaAdd> => {
      // Serialize uploads to this offering across API instances before counting or storing.
      const { rows: [offering] } = await tx.query<{ category_id: string }>(
        'select category_id from public.offerings where id = $1 and worker_id = $2 for no key update',
        [offeringId, workerId],
      );
      if (!offering) return 'not_found';
      const { rows: [count] } = await tx.query<{ total: number }>(
        'select count(*)::int as total from public.offering_media where offering_id = $1',
        [offeringId],
      );
      if (count!.total >= OFFERING_MEDIA_MAX_ITEMS) return 'media_limit_reached';
      const file_path = await store();
      const { rows: [media] } = await tx.query<{ id: string }>(
        `insert into public.offering_media (offering_id, kind, file_path, created_at)
         values ($1, $2, $3, clock_timestamp()) returning id`,
        [offeringId, kind, file_path],
      );
      return { id: media!.id, kind, file_path, category_id: offering.category_id };
    });
  }

  removeMedia(workerId: string, categoryId: string, mediaId: string) {
    return this.db.asUser(workerId, async (tx) => {
      const result = await tx.query(
        `delete from public.offering_media m using public.offerings o
         where m.offering_id = o.id and o.worker_id = $1 and o.category_id = $2 and m.id = $3`,
        [workerId, categoryId, mediaId],
      );
      return result.rowCount === 1;
    });
  }

  /** The offerings_api_insert and _update policies check the worker again. Statistics columns are not in the statement. */
  save(workerId: string, categoryId: string, input: Parameters<OfferingRepository['save']>[2]) {
    return this.db.asUser(workerId, async (tx): Promise<OfferingSave> => {
      const {
        rows: [saved],
      } = await tx.query<{ id: string; created: boolean }>(
        `insert into public.offerings (worker_id, category_id, rate_cents, currency, base_location,
                                       max_distance_km, availability, is_active)
         select $1, c.id, $3::bigint, $4, ST_SetSRID(ST_MakePoint($6, $5), 4326)::geography, $7, $8::jsonb,
                coalesce($9::boolean, true)
         from public.categories c where c.id = $2 and c.is_active
         on conflict (worker_id, category_id) do update set
           rate_cents = excluded.rate_cents, currency = excluded.currency,
           base_location = ST_SetSRID(ST_MakePoint($6, $5), 4326)::geography, max_distance_km = excluded.max_distance_km,
           availability = excluded.availability,
           is_active = coalesce($9::boolean, public.offerings.is_active)
         returning id, (xmax = 0) as created`,
        [
          workerId,
          categoryId,
          input.rate_cents,
          input.currency,
          input.base_location.lat,
          input.base_location.lng,
          input.max_distance_km,
          JSON.stringify(input.availability),
          input.is_active ?? null,
        ],
      );
      if (!saved) return 'not_found';
      const {
        rows: [row],
      } = await tx.query<Row>(`${select} where o.id = $1`, [saved.id]);
      return { offering: toOffering(row!), created: saved.created };
    });
  }
}
