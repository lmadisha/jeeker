import type { Offering } from '@jeeker/shared';

import type { Db } from '../db';
import { normalizeAvailability } from './offering.input';
import type { OfferingRepository, OfferingSave } from './offering.repository';

interface Row extends Omit<Offering, 'rate_cents' | 'rating_avg' | 'base_location' | 'availability'> {
  rate_cents: string | null;
  rating_avg: string | null;
  availability: unknown;
  lat: number;
  lng: number;
}

const select = `select o.id, o.category_id, c.name as category_name, o.rate_cents, o.currency,
    ST_Y(o.base_location::geometry) as lat, ST_X(o.base_location::geometry) as lng,
    o.max_distance_km, o.availability, o.is_active, o.jobs_completed, o.rating_avg
  from public.offerings o join public.categories c on c.id = o.category_id`;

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
           base_location = excluded.base_location, max_distance_km = excluded.max_distance_km,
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
