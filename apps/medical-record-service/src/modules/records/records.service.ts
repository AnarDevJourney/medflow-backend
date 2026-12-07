import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, In, Not } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';
import {
  BodyFindingResponse,
  toBodyFindingResponse,
  toVitalsResponse,
  VitalsResponse,
} from '../encounters/encounter.mapper';
import { BodyFinding } from '../encounters/entities/body-finding.entity';
import { Encounter } from '../encounters/entities/encounter.entity';
import { VitalSigns } from '../encounters/entities/vital-signs.entity';
import { LabOrder, LabOrderStatus } from '../lab/entities/lab-order.entity';
import { LabOrderResponse, toLabOrderResponses } from '../lab/lab.mapper';

// The body map over all visits (3D phase): marks grouped by region and
// side, so "the same place in 3 visits" is one group with visitCount 3
export interface BodyMapGroup {
  region: string;
  side: string;
  visitCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  // newest first
  findings: (BodyFindingResponse & {
    encounterId: string;
    encounterStartedAt: string;
    doctorName: string;
    departmentName: string;
  })[];
}

// One visit of the patient's medical history
export interface TimelineEntry {
  id: string;
  appointmentType: string;
  status: string;
  startedAt: string;
  closedAt: string | null;
  doctorName: string;
  departmentName: string;
  chiefComplaint: string | null;
  followUpInDays: number | null;
  // the primary diagnosis (null while none is chosen)
  primaryDiagnosis: {
    icd10Code: string | null;
    description: string;
    titleEn: string | null;
    titleAz: string | null;
    titleRu: string | null;
  } | null;
  diagnosisCount: number;
  prescriptionCount: number;
  labOrderCount: number;
  abnormalLabCount: number;
}

// A drug the patient is taking now: from a prescription that is not
// cancelled and whose days have not run out
export interface ActiveMedication {
  prescriptionId: string;
  encounterId: string;
  itemId: string;
  medicationId: string | null;
  medicationName: string;
  medicationNameAz: string | null;
  medicationNameRu: string | null;
  drugClass: string | null;
  form: string | null;
  dosage: string;
  frequency: string;
  route: string;
  durationDays: number;
  instructions: string | null;
  doctorName: string;
  startedAt: string;
  endsAt: string;
}

export interface TopDiagnoses {
  from: string;
  to: string;
  totalVisits: number;
  totalDiagnoses: number;
  items: {
    code: string;
    titleEn: string;
    titleAz: string | null;
    titleRu: string | null;
    count: number;
  }[];
}

export interface LabStats {
  open: { ordered: number; collected: number; urgent: number };
  completedToday: number;
  // last 30 days
  completed30d: number;
  avgTurnaroundMinutes: number | null;
  abnormalPercent: number | null;
  // the last 14 clinic days, oldest first, zeros included
  daily: { date: string; completed: number; abnormal: number }[];
}

const CLINIC = 'Asia/Baku';
const clinicDay = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC }).format(d);
const dayStart = (day: string) => new Date(`${day}T00:00:00+04:00`);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const iso = (d: Date | string | null) =>
  d === null ? null : new Date(d).toISOString();

// DOC 8.6 — the patient's medical history (doctors, nurses) and the
// clinical statistics. Read-only views over the visits.
@Injectable()
export class RecordsService {
  constructor(private readonly dataSource: DataSource) {}

  // Every visit, newest first, with its primary diagnosis and counts
  async timeline(patientId: string): Promise<TimelineEntry[]> {
    const rows = await this.dataSource.query<
      {
        id: string;
        appointment_type: string;
        status: string;
        started_at: Date;
        closed_at: Date | null;
        doctor_name: string;
        department_name: string;
        chief_complaint: string | null;
        follow_up_in_days: number | null;
        icd10_code: string | null;
        description: string | null;
        title_en: string | null;
        title_az: string | null;
        title_ru: string | null;
        dx_count: number;
        rx_count: number;
        lab_count: number;
        abnormal_count: number;
      }[]
    >(
      `SELECT e.id, e.appointment_type, e.status, e.started_at, e.closed_at,
              e.doctor_name, e.department_name, e.chief_complaint, e.follow_up_in_days,
              d.icd10_code, d.description, c.title_en, c.title_az, c.title_ru,
              (SELECT count(*) FROM diagnoses x WHERE x.encounter_id = e.id)::int AS dx_count,
              (SELECT count(*) FROM prescriptions p
                WHERE p.encounter_id = e.id AND p.status <> 'CANCELLED')::int AS rx_count,
              (SELECT count(*) FROM lab_orders l
                WHERE l.encounter_id = e.id AND l.status <> 'CANCELLED')::int AS lab_count,
              (SELECT count(*) FROM lab_orders l
                WHERE l.encounter_id = e.id AND l.is_abnormal)::int AS abnormal_count
       FROM encounters e
       LEFT JOIN diagnoses d ON d.encounter_id = e.id AND d.type = 'PRIMARY'
       LEFT JOIN icd10_codes c ON c.code = d.icd10_code
       WHERE e.patient_id = $1
       ORDER BY e.started_at DESC
       LIMIT 200`,
      [patientId],
    );
    return rows.map((r) => ({
      id: r.id,
      appointmentType: r.appointment_type,
      status: r.status,
      startedAt: iso(r.started_at)!,
      closedAt: iso(r.closed_at),
      doctorName: r.doctor_name,
      departmentName: r.department_name,
      chiefComplaint: r.chief_complaint,
      followUpInDays: r.follow_up_in_days,
      primaryDiagnosis: r.description
        ? {
            icd10Code: r.icd10_code,
            description: r.description,
            titleEn: r.title_en,
            titleAz: r.title_az,
            titleRu: r.title_ru,
          }
        : null,
      diagnosisCount: r.dx_count,
      prescriptionCount: r.rx_count,
      labOrderCount: r.lab_count,
      abnormalLabCount: r.abnormal_count,
    }));
  }

  // Every mark on the body map, grouped by region + side; places seen in
  // most visits first, then the most recent
  async bodyMap(patientId: string): Promise<BodyMapGroup[]> {
    const findings = await this.dataSource.manager.find(BodyFinding, {
      where: { patientId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 1000,
    });
    if (findings.length === 0) return [];
    const encounters = await this.dataSource.manager.find(Encounter, {
      select: ['id', 'startedAt', 'doctorName', 'departmentName'],
      where: { id: In([...new Set(findings.map((f) => f.encounterId))]) },
    });
    const visit = new Map(encounters.map((e) => [e.id, e]));
    const groups = new Map<string, BodyMapGroup & { visits: Set<string> }>();
    for (const f of findings) {
      const e = visit.get(f.encounterId)!;
      const key = `${f.region}:${f.side}`;
      const startedAt = e.startedAt.toISOString();
      let group = groups.get(key);
      if (!group) {
        group = {
          region: f.region,
          side: f.side,
          visitCount: 0,
          firstSeenAt: startedAt,
          lastSeenAt: startedAt,
          findings: [],
          visits: new Set(),
        };
        groups.set(key, group);
      }
      group.visits.add(f.encounterId);
      if (startedAt < group.firstSeenAt) group.firstSeenAt = startedAt;
      if (startedAt > group.lastSeenAt) group.lastSeenAt = startedAt;
      group.findings.push({
        ...toBodyFindingResponse(f),
        encounterId: e.id,
        encounterStartedAt: startedAt,
        doctorName: e.doctorName,
        departmentName: e.departmentName,
      });
    }
    return [...groups.values()]
      .map(({ visits, ...group }) => ({
        ...group,
        visitCount: visits.size,
        findings: group.findings.sort((a, b) =>
          b.encounterStartedAt.localeCompare(a.encounterStartedAt),
        ),
      }))
      .sort(
        (a, b) =>
          b.visitCount - a.visitCount ||
          b.lastSeenAt.localeCompare(a.lastSeenAt),
      );
  }

  // Every set of measurements, oldest first (trend charts)
  async vitals(
    patientId: string,
  ): Promise<(VitalsResponse & { encounterId: string })[]> {
    const rows = await this.dataSource.manager.find(VitalSigns, {
      where: { patientId },
      order: { recordedAt: 'DESC' },
      take: 500,
    });
    return rows
      .reverse()
      .map((v) => ({ ...toVitalsResponse(v), encounterId: v.encounterId }));
  }

  // Every lab order (not cancelled) with its results, newest first
  async labResults(patientId: string): Promise<LabOrderResponse[]> {
    const em = this.dataSource.manager;
    const orders = await em.find(LabOrder, {
      where: { patientId, status: Not(In([LabOrderStatus.CANCELLED])) },
      order: { createdAt: 'DESC' },
      take: 300,
    });
    return toLabOrderResponses(em, orders);
  }

  async medications(patientId: string): Promise<ActiveMedication[]> {
    const rows = await this.dataSource.query<
      {
        prescription_id: string;
        encounter_id: string;
        item_id: string;
        medication_id: string | null;
        medication_name: string;
        name_az: string | null;
        name_ru: string | null;
        drug_class: string | null;
        form: string | null;
        dosage: string;
        frequency: string;
        route: string;
        duration_days: number;
        instructions: string | null;
        doctor_name: string;
        created_at: Date;
        ends_at: Date;
      }[]
    >(
      `SELECT p.id AS prescription_id, p.encounter_id, i.id AS item_id, i.medication_id,
              i.medication_name, m.name_az, m.name_ru, m.drug_class, i.form, i.dosage,
              i.frequency, i.route, i.duration_days, i.instructions, p.doctor_name,
              p.created_at, p.created_at + make_interval(days => i.duration_days) AS ends_at
       FROM prescription_items i
       JOIN prescriptions p ON p.id = i.prescription_id
       LEFT JOIN medications m ON m.id = i.medication_id
       WHERE p.patient_id = $1 AND p.status = 'ACTIVE'
         AND p.created_at + make_interval(days => i.duration_days) > now()
       ORDER BY p.created_at DESC, i.position`,
      [patientId],
    );
    return rows.map((r) => ({
      prescriptionId: r.prescription_id,
      encounterId: r.encounter_id,
      itemId: r.item_id,
      medicationId: r.medication_id,
      medicationName: r.medication_name,
      medicationNameAz: r.name_az,
      medicationNameRu: r.name_ru,
      drugClass: r.drug_class,
      form: r.form,
      dosage: r.dosage,
      frequency: r.frequency,
      route: r.route,
      durationDays: r.duration_days,
      instructions: r.instructions,
      doctorName: r.doctor_name,
      startedAt: iso(r.created_at)!,
      endsAt: iso(r.ends_at)!,
    }));
  }

  // The 10 most frequent coded diagnoses of visits started in the period
  // (counts only — no patients; ADMIN reads it)
  async topDiagnoses(from?: string, to?: string): Promise<TopDiagnoses> {
    const end = to ?? clinicDay();
    const start = from ?? addDays(end, -29);
    if (start > end) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'from must not be after to',
        { field: 'from' },
      );
    }
    const params = [dayStart(start), dayStart(addDays(end, 1))];
    const items = await this.dataSource.query<
      {
        code: string;
        title_en: string;
        title_az: string | null;
        title_ru: string | null;
        count: number;
      }[]
    >(
      `SELECT d.icd10_code AS code, c.title_en, c.title_az, c.title_ru, count(*)::int AS count
       FROM diagnoses d
       JOIN encounters e ON e.id = d.encounter_id
       JOIN icd10_codes c ON c.code = d.icd10_code
       WHERE e.started_at >= $1 AND e.started_at < $2
       GROUP BY 1, 2, 3, 4
       ORDER BY count DESC, code
       LIMIT 10`,
      params,
    );
    const [totals] = await this.dataSource.query<
      { visits: number; diagnoses: number }[]
    >(
      `SELECT count(DISTINCT e.id)::int AS visits, count(d.id)::int AS diagnoses
       FROM encounters e LEFT JOIN diagnoses d ON d.encounter_id = e.id
       WHERE e.started_at >= $1 AND e.started_at < $2`,
      params,
    );
    return {
      from: start,
      to: end,
      totalVisits: totals.visits,
      totalDiagnoses: totals.diagnoses,
      items: items.map((r) => ({
        code: r.code,
        titleEn: r.title_en,
        titleAz: r.title_az,
        titleRu: r.title_ru,
        count: r.count,
      })),
    };
  }

  // The lab's workload: open orders now, today's and the last 30 days'
  // results, how long a result takes, how many are abnormal
  async labStats(departmentId?: string): Promise<LabStats> {
    const today = clinicDay();
    // $1 = the department (or NULL = all), the rest per query
    const dept = '($1::uuid IS NULL OR department_id = $1)';
    const d = departmentId ?? null;
    const [open] = await this.dataSource.query<
      { ordered: number; collected: number; urgent: number }[]
    >(
      `SELECT count(*) FILTER (WHERE status = 'ORDERED')::int AS ordered,
              count(*) FILTER (WHERE status = 'SAMPLE_COLLECTED')::int AS collected,
              count(*) FILTER (WHERE priority = 'URGENT')::int AS urgent
       FROM lab_orders
       WHERE status IN ('ORDERED', 'SAMPLE_COLLECTED') AND ${dept}`,
      [d],
    );
    const [done] = await this.dataSource.query<
      {
        total: number;
        today: number;
        avg_minutes: number | null;
        abnormal: number;
      }[]
    >(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE completed_at >= $3)::int AS today,
              round(avg(extract(epoch FROM completed_at - created_at)) / 60)::int AS avg_minutes,
              count(*) FILTER (WHERE is_abnormal)::int AS abnormal
       FROM lab_orders
       WHERE status = 'COMPLETED' AND completed_at >= $2 AND ${dept}`,
      [d, dayStart(addDays(today, -29)), dayStart(today)],
    );
    const daily = await this.dataSource.query<
      { day: string; completed: number; abnormal: number }[]
    >(
      `SELECT to_char(completed_at AT TIME ZONE '${CLINIC}', 'YYYY-MM-DD') AS day,
              count(*)::int AS completed,
              count(*) FILTER (WHERE is_abnormal)::int AS abnormal
       FROM lab_orders
       WHERE status = 'COMPLETED' AND completed_at >= $2 AND ${dept}
       GROUP BY 1`,
      [d, dayStart(addDays(today, -13))],
    );
    const byDay = new Map(daily.map((row) => [row.day, row]));
    return {
      open,
      completedToday: done.today,
      completed30d: done.total,
      avgTurnaroundMinutes: done.avg_minutes,
      abnormalPercent:
        done.total > 0 ? Math.round((done.abnormal / done.total) * 100) : null,
      daily: Array.from({ length: 14 }, (_, i) => {
        const date = addDays(today, i - 13);
        const row = byDay.get(date);
        return {
          date,
          completed: row?.completed ?? 0,
          abnormal: row?.abnormal ?? 0,
        };
      }),
    };
  }
}
