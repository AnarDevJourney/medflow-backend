import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CLINIC_TZ,
  percent,
  resolveStatsRange,
  type StatsRangeQueryDto,
} from '@medflow/common';

// GET /records/stats/clinical (records.stats) — the dashboard's clinical
// charts for a period. Counts and shares only: no patient appears here.
export interface ClinicalInsights {
  from: string;
  to: string;
  totals: {
    visits: number; // started in the period
    visitsPrevious: number;
    patients: number; // distinct
    closed: number;
    avgVisitMinutes: number | null;
    followUpRate: number | null; // % of closed visits with a follow-up
    prescriptions: number;
    allergyOverrides: number; // prescribed despite an allergy warning
    labOrders: number;
    abnormalRate: number | null; // % of completed lab results
    avgTurnaroundMinutes: number | null;
  };
  daily: { date: string; visits: number; closed: number }[];
  departments: {
    name: string;
    code: string;
    visits: number;
    patients: number;
  }[];
  // ICD-10 chapters of the diagnoses made in the period
  chapters: { chapterNo: number; count: number }[];
  medications: {
    name: string;
    nameAz: string | null;
    nameRu: string | null;
    count: number;
  }[];
  labTests: {
    code: string;
    name: string;
    nameAz: string | null;
    nameRu: string | null;
    count: number;
    abnormal: number;
  }[];
  // vitals taken in the period, by guideline category
  bloodPressure: {
    NORMAL: number;
    ELEVATED: number;
    STAGE_1: number;
    STAGE_2: number;
  };
  bmi: { UNDER: number; NORMAL: number; OVER: number; OBESE: number };
  bodyRegions: { region: string; count: number }[];
}

@Injectable()
export class ClinicalStatsService {
  constructor(private readonly dataSource: DataSource) {}

  async clinical(query: StatsRangeQueryDto): Promise<ClinicalInsights> {
    const range = resolveStatsRange(query);
    const p = [range.start, range.end];
    const q = <T>(sql: string, params: unknown[] = p) =>
      this.dataSource.query<T[]>(sql, params);
    const tz = CLINIC_TZ;

    const [
      [visits],
      [previous],
      [rx],
      [lab],
      daily,
      departments,
      chapters,
      medications,
      labTests,
      [bp],
      [bmi],
      regions,
    ] = await Promise.all([
      q<{
        visits: number;
        patients: number;
        closed: number;
        minutes: number | null;
        follow: number;
      }>(
        `SELECT count(*)::int AS visits, count(DISTINCT patient_id)::int AS patients,
                count(*) FILTER (WHERE status = 'CLOSED')::int AS closed,
                round(avg(extract(epoch FROM closed_at - started_at) / 60)
                  FILTER (WHERE status = 'CLOSED' AND closed_at > started_at
                          AND closed_at - started_at < interval '12 hours'))::int AS minutes,
                count(*) FILTER (WHERE status = 'CLOSED' AND follow_up_in_days IS NOT NULL)::int AS follow
           FROM encounters WHERE started_at >= $1 AND started_at < $2`,
      ),
      q<{ visits: number }>(
        `SELECT count(*)::int AS visits FROM encounters WHERE started_at >= $1 AND started_at < $2`,
        [range.previousStart, range.previousEnd],
      ),
      q<{ total: number; overrides: number }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE allergy_warning_acknowledged)::int AS overrides
           FROM prescriptions WHERE created_at >= $1 AND created_at < $2 AND status <> 'CANCELLED'`,
      ),
      q<{
        total: number;
        completed: number;
        abnormal: number;
        minutes: number | null;
      }>(
        `SELECT count(*) FILTER (WHERE status <> 'CANCELLED')::int AS total,
                count(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                count(*) FILTER (WHERE status = 'COMPLETED' AND is_abnormal)::int AS abnormal,
                round(avg(extract(epoch FROM completed_at - created_at) / 60)
                  FILTER (WHERE status = 'COMPLETED'))::int AS minutes
           FROM lab_orders WHERE created_at >= $1 AND created_at < $2`,
      ),
      q<{ day: string; visits: number; closed: number }>(
        `SELECT to_char(started_at AT TIME ZONE '${tz}', 'YYYY-MM-DD') AS day,
                count(*)::int AS visits, count(*) FILTER (WHERE status = 'CLOSED')::int AS closed
           FROM encounters WHERE started_at >= $1 AND started_at < $2 GROUP BY 1`,
      ),
      q<{ name: string; code: string; visits: number; patients: number }>(
        `SELECT max(department_name) AS name, max(department_code) AS code,
                count(*)::int AS visits, count(DISTINCT patient_id)::int AS patients
           FROM encounters WHERE started_at >= $1 AND started_at < $2
          GROUP BY department_id ORDER BY visits DESC, name`,
      ),
      q<{ chapter_no: number; n: number }>(
        `SELECT c.chapter_no, count(*)::int AS n
           FROM diagnoses d JOIN icd10_codes c ON c.code = d.icd10_code
          WHERE d.created_at >= $1 AND d.created_at < $2 AND c.chapter_no IS NOT NULL
          GROUP BY 1 ORDER BY n DESC`,
      ),
      q<{
        name: string;
        name_az: string | null;
        name_ru: string | null;
        n: number;
      }>(
        `SELECT min(coalesce(m.name, i.medication_name)) AS name,
                min(m.name_az) AS name_az, min(m.name_ru) AS name_ru, count(*)::int AS n
           FROM prescription_items i
           JOIN prescriptions r ON r.id = i.prescription_id
           LEFT JOIN medications m ON m.id = i.medication_id
          WHERE r.created_at >= $1 AND r.created_at < $2 AND r.status <> 'CANCELLED'
          GROUP BY lower(coalesce(m.name, i.medication_name))
          ORDER BY n DESC, 1 LIMIT 8`,
      ),
      q<{
        code: string;
        name: string;
        name_az: string | null;
        name_ru: string | null;
        n: number;
        abnormal: number;
      }>(
        `SELECT o.test_code AS code, min(o.test_name) AS name, t.name_az, t.name_ru,
                count(*)::int AS n,
                count(*) FILTER (WHERE o.status = 'COMPLETED' AND o.is_abnormal)::int AS abnormal
           FROM lab_orders o LEFT JOIN lab_test_types t ON t.code = o.test_code
          WHERE o.created_at >= $1 AND o.created_at < $2 AND o.status <> 'CANCELLED'
          GROUP BY o.test_code, t.name_az, t.name_ru
          ORDER BY n DESC, code LIMIT 8`,
      ),
      // ACC/AHA categories; the higher of the two readings decides
      q<{ normal: number; elevated: number; stage1: number; stage2: number }>(
        `SELECT count(*) FILTER (WHERE systolic_bp < 120 AND diastolic_bp < 80)::int AS normal,
                count(*) FILTER (WHERE systolic_bp BETWEEN 120 AND 129 AND diastolic_bp < 80)::int AS elevated,
                count(*) FILTER (WHERE (systolic_bp BETWEEN 130 AND 139 OR diastolic_bp BETWEEN 80 AND 89)
                                   AND systolic_bp < 140 AND diastolic_bp < 90)::int AS stage1,
                count(*) FILTER (WHERE systolic_bp >= 140 OR diastolic_bp >= 90)::int AS stage2
           FROM vital_signs
          WHERE recorded_at >= $1 AND recorded_at < $2
            AND systolic_bp IS NOT NULL AND diastolic_bp IS NOT NULL`,
      ),
      q<{ under: number; normal: number; over: number; obese: number }>(
        `SELECT count(*) FILTER (WHERE bmi < 18.5)::int AS under,
                count(*) FILTER (WHERE bmi >= 18.5 AND bmi < 25)::int AS normal,
                count(*) FILTER (WHERE bmi >= 25 AND bmi < 30)::int AS over,
                count(*) FILTER (WHERE bmi >= 30)::int AS obese
           FROM vital_signs WHERE recorded_at >= $1 AND recorded_at < $2 AND bmi IS NOT NULL`,
      ),
      q<{ region: string; n: number }>(
        `SELECT region, count(*)::int AS n FROM body_findings
          WHERE created_at >= $1 AND created_at < $2
          GROUP BY region ORDER BY n DESC, region LIMIT 8`,
      ),
    ]);

    const dayOf = new Map(daily.map((d) => [d.day, d]));
    return {
      from: range.from,
      to: range.to,
      totals: {
        visits: visits.visits,
        visitsPrevious: previous.visits,
        patients: visits.patients,
        closed: visits.closed,
        avgVisitMinutes: visits.minutes,
        followUpRate: percent(visits.follow, visits.closed),
        prescriptions: rx.total,
        allergyOverrides: rx.overrides,
        labOrders: lab.total,
        abnormalRate: percent(lab.abnormal, lab.completed),
        avgTurnaroundMinutes: lab.minutes,
      },
      daily: range.days.map((date) => ({
        date,
        visits: dayOf.get(date)?.visits ?? 0,
        closed: dayOf.get(date)?.closed ?? 0,
      })),
      departments,
      chapters: chapters.map((c) => ({ chapterNo: c.chapter_no, count: c.n })),
      medications: medications.map((m) => ({
        name: m.name,
        nameAz: m.name_az,
        nameRu: m.name_ru,
        count: m.n,
      })),
      labTests: labTests.map((t) => ({
        code: t.code,
        name: t.name,
        nameAz: t.name_az,
        nameRu: t.name_ru,
        count: t.n,
        abnormal: t.abnormal,
      })),
      bloodPressure: {
        NORMAL: bp.normal,
        ELEVATED: bp.elevated,
        STAGE_1: bp.stage1,
        STAGE_2: bp.stage2,
      },
      bmi: {
        UNDER: bmi.under,
        NORMAL: bmi.normal,
        OVER: bmi.over,
        OBESE: bmi.obese,
      },
      bodyRegions: regions.map((r) => ({ region: r.region, count: r.n })),
    };
  }
}
