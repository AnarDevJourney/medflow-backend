import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const TZ = 'Asia/Baku'; // DOC 12: months and ages in clinic time

export const AGE_GROUPS = ['0-17', '18-39', '40-64', '65+'] as const;

export interface PatientStats {
  totals: {
    active: number;
    inactive: number;
    newThisMonth: number;
    newLastMonth: number;
  };
  // The last 12 months, oldest first, empty months as 0 — 'YYYY-MM'
  monthly: { month: string; count: number }[];
  // Active patients only
  gender: { MALE: number; FEMALE: number };
  ageGroups: { group: (typeof AGE_GROUPS)[number]; count: number }[];
  // Dashboard additions (active patients): 10-year bands × sex
  pyramid: { band: (typeof AGE_BANDS)[number]; male: number; female: number }[];
  bloodTypes: { type: string; count: number }[]; // unknown = 'UNKNOWN'
  allergies: {
    patients: number; // patients with at least one allergy
    byCategory: Record<string, number>;
    bySeverity: Record<string, number>;
  };
  conditions: {
    active: number;
    resolved: number;
    // most common active chronic conditions
    top: { name: string; icd10Code: string | null; count: number }[];
  };
}

export const AGE_BANDS = [
  '0-9',
  '10-19',
  '20-29',
  '30-39',
  '40-49',
  '50-59',
  '60-69',
  '70+',
] as const;
const BLOOD_TYPES = [
  'O_POS',
  'O_NEG',
  'A_POS',
  'A_NEG',
  'B_POS',
  'B_NEG',
  'AB_POS',
  'AB_NEG',
];

// GET /patients/stats (DOC 8.4, ADMIN): totals, new per month, gender and
// age-group distribution. Plain aggregate SQL — a few thousand rows at most.
@Injectable()
export class PatientStatsService {
  constructor(private readonly dataSource: DataSource) {}

  async stats(): Promise<PatientStats> {
    const [totals] = await this.dataSource.query<
      {
        active: string;
        inactive: string;
        this_month: string;
        last_month: string;
      }[]
    >(
      `WITH m AS (SELECT date_trunc('month', now() AT TIME ZONE $1) AS start)
       SELECT count(*) FILTER (WHERE is_active)     AS active,
              count(*) FILTER (WHERE NOT is_active) AS inactive,
              count(*) FILTER (WHERE (created_at AT TIME ZONE $1) >= m.start) AS this_month,
              count(*) FILTER (WHERE (created_at AT TIME ZONE $1) >= m.start - interval '1 month'
                                 AND (created_at AT TIME ZONE $1) <  m.start) AS last_month
       FROM patients, m`,
      [TZ],
    );

    const monthly = await this.dataSource.query<
      { month: string; count: string }[]
    >(
      `WITH months AS (
         SELECT generate_series(
           date_trunc('month', now() AT TIME ZONE $1) - interval '11 months',
           date_trunc('month', now() AT TIME ZONE $1),
           interval '1 month') AS start
       )
       SELECT to_char(months.start, 'YYYY-MM') AS month, count(p.id) AS count
       FROM months
       LEFT JOIN patients p
         ON date_trunc('month', p.created_at AT TIME ZONE $1) = months.start
       GROUP BY months.start
       ORDER BY months.start`,
      [TZ],
    );

    const gender = await this.dataSource.query<
      { gender: 'MALE' | 'FEMALE'; count: string }[]
    >(
      `SELECT gender, count(*) AS count FROM patients WHERE is_active GROUP BY gender`,
    );

    const ages = await this.dataSource.query<
      { group: string; count: string }[]
    >(
      `SELECT CASE
                WHEN a < 18 THEN '0-17'
                WHEN a < 40 THEN '18-39'
                WHEN a < 65 THEN '40-64'
                ELSE '65+'
              END AS group, count(*) AS count
       FROM (SELECT date_part('year', age((now() AT TIME ZONE $1)::date, date_of_birth)) AS a
             FROM patients WHERE is_active) t
       GROUP BY 1`,
      [TZ],
    );

    const [
      pyramid,
      blood,
      allergyRows,
      [allergyPatients],
      conditionRows,
      topConditions,
    ] = await Promise.all([
      this.dataSource.query<{ band: string; gender: string; count: string }[]>(
        `SELECT CASE WHEN a >= 70 THEN '70+'
                       ELSE (floor(a / 10) * 10)::int || '-' || (floor(a / 10) * 10 + 9)::int END AS band,
                  gender, count(*) AS count
             FROM (SELECT gender, date_part('year', age((now() AT TIME ZONE $1)::date, date_of_birth)) AS a
                     FROM patients WHERE is_active) t
            GROUP BY 1, 2`,
        [TZ],
      ),
      this.dataSource.query<{ type: string | null; count: string }[]>(
        `SELECT blood_type::text AS type, count(*) AS count FROM patients WHERE is_active GROUP BY 1`,
      ),
      this.dataSource.query<
        { category: string; severity: string; count: string }[]
      >(
        `SELECT a.category::text, a.severity::text, count(*) AS count
             FROM patient_allergies a JOIN patients p ON p.id = a.patient_id AND p.is_active
            GROUP BY 1, 2`,
      ),
      this.dataSource.query<{ count: string }[]>(
        `SELECT count(DISTINCT a.patient_id) AS count
             FROM patient_allergies a JOIN patients p ON p.id = a.patient_id AND p.is_active`,
      ),
      this.dataSource.query<{ status: string; count: string }[]>(
        `SELECT c.status::text, count(*) AS count
             FROM patient_conditions c JOIN patients p ON p.id = c.patient_id AND p.is_active
            GROUP BY 1`,
      ),
      this.dataSource.query<
        { name: string; code: string | null; count: string }[]
      >(
        `SELECT min(c.name) AS name, c.icd10_code AS code, count(*) AS count
             FROM patient_conditions c JOIN patients p ON p.id = c.patient_id AND p.is_active
            WHERE c.status = 'ACTIVE'
            GROUP BY c.icd10_code, CASE WHEN c.icd10_code IS NULL THEN lower(c.name) END
            ORDER BY count(*) DESC, 1 LIMIT 6`,
      ),
    ]);

    const bands = new Map<string, { male: number; female: number }>(
      AGE_BANDS.map((b) => [b, { male: 0, female: 0 }]),
    );
    for (const r of pyramid) {
      const band = bands.get(r.band);
      if (!band) continue;
      if (r.gender === 'MALE') band.male += Number(r.count);
      else band.female += Number(r.count);
    }
    const bloodOf = new Map(
      blood.map((b) => [b.type ?? 'UNKNOWN', Number(b.count)]),
    );
    const byCategory: Record<string, number> = {
      DRUG: 0,
      FOOD: 0,
      ENVIRONMENTAL: 0,
      OTHER: 0,
    };
    const bySeverity: Record<string, number> = {
      MILD: 0,
      MODERATE: 0,
      SEVERE: 0,
    };
    for (const r of allergyRows) {
      byCategory[r.category] = (byCategory[r.category] ?? 0) + Number(r.count);
      bySeverity[r.severity] = (bySeverity[r.severity] ?? 0) + Number(r.count);
    }
    const conditionOf = new Map(
      conditionRows.map((c) => [c.status, Number(c.count)]),
    );

    const byGender = Object.fromEntries(
      gender.map((g) => [g.gender, Number(g.count)]),
    );
    const byAge = Object.fromEntries(
      ages.map((a) => [a.group, Number(a.count)]),
    );
    return {
      totals: {
        active: Number(totals.active),
        inactive: Number(totals.inactive),
        newThisMonth: Number(totals.this_month),
        newLastMonth: Number(totals.last_month),
      },
      monthly: monthly.map((m) => ({ month: m.month, count: Number(m.count) })),
      gender: { MALE: byGender.MALE ?? 0, FEMALE: byGender.FEMALE ?? 0 },
      ageGroups: AGE_GROUPS.map((group) => ({
        group,
        count: byAge[group] ?? 0,
      })),
      pyramid: AGE_BANDS.map((band) => ({ band, ...bands.get(band)! })),
      bloodTypes: [...BLOOD_TYPES, 'UNKNOWN'].map((type) => ({
        type,
        count: bloodOf.get(type) ?? 0,
      })),
      allergies: {
        patients: Number(allergyPatients.count),
        byCategory,
        bySeverity,
      },
      conditions: {
        active: conditionOf.get('ACTIVE') ?? 0,
        resolved: conditionOf.get('RESOLVED') ?? 0,
        top: topConditions.map((c) => ({
          name: c.name,
          icd10Code: c.code,
          count: Number(c.count),
        })),
      },
    };
  }
}
