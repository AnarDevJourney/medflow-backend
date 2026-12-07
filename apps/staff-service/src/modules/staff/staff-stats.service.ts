import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { addClinicDays, clinicDay } from '@medflow/common';

const ROLES = [
  'ADMIN',
  'DOCTOR',
  'NURSE',
  'RECEPTIONIST',
  'ACCOUNTANT',
] as const;
type RoleCounts = Record<(typeof ROLES)[number], number>;
const zeroRoles = (): RoleCounts =>
  Object.fromEntries(ROLES.map((r) => [r, 0])) as RoleCounts;

// GET /staff/stats (staff.stats) — the team on the dashboard: who works
// where, who joined, who is away and how many doctor hours each weekday has.
export interface StaffStats {
  totals: {
    active: number;
    invited: number;
    deactivated: number;
    awayToday: number;
  };
  byRole: RoleCounts; // active staff
  departments: ({ name: string; code: string; total: number } & RoleCounts)[];
  // hire dates of active staff, the last 12 months, zeros included
  hires: { month: string; count: number }[];
  // starts within the next 30 days or is running today
  upcomingTimeOff: {
    name: string;
    role: string;
    department: string | null;
    type: string;
    startDate: string;
    endDate: string;
  }[];
  // days off taken this year by type (inclusive day count)
  timeOffDays: Record<
    'DAY_OFF' | 'VACATION' | 'SICK_LEAVE' | 'TRAINING',
    number
  >;
  // doctor schedule hours per ISO weekday (active doctors, active rows)
  coverage: { weekday: number; hours: number; doctors: number }[];
}

@Injectable()
export class StaffStatsService {
  constructor(private readonly dataSource: DataSource) {}

  async stats(): Promise<StaffStats> {
    const today = clinicDay();
    const in30 = addClinicDays(today, 30);
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const q = <T>(sql: string, params: unknown[] = []) =>
      this.dataSource.query<T[]>(sql, params);

    const [[totals], roles, departments, hires, timeOff, [days], coverage] =
      await Promise.all([
        q<{
          active: number;
          invited: number;
          deactivated: number;
          away: number;
        }>(
          `SELECT count(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
                  count(*) FILTER (WHERE status = 'INVITED')::int AS invited,
                  count(*) FILTER (WHERE status = 'DEACTIVATED')::int AS deactivated,
                  (SELECT count(DISTINCT t.staff_member_id)::int FROM time_off t
                     JOIN staff_members m ON m.id = t.staff_member_id AND m.status = 'ACTIVE'
                    WHERE $1::date BETWEEN t.start_date AND t.end_date) AS away
             FROM staff_members`,
          [today],
        ),
        q<{ role: string; n: number }>(
          `SELECT role::text, count(*)::int AS n FROM staff_members WHERE status = 'ACTIVE' GROUP BY 1`,
        ),
        q<{ name: string; code: string; role: string; n: number }>(
          `SELECT d.name, d.code, m.role::text AS role, count(*)::int AS n
             FROM staff_members m JOIN departments d ON d.id = m.department_id
            WHERE m.status = 'ACTIVE'
            GROUP BY d.id, d.name, d.code, m.role`,
        ),
        q<{ month: string; n: number }>(
          `SELECT to_char(hire_date, 'YYYY-MM') AS month, count(*)::int AS n
             FROM staff_members
            WHERE status = 'ACTIVE' AND hire_date >= date_trunc('month', $1::date) - interval '11 months'
            GROUP BY 1`,
          [today],
        ),
        q<{
          first_name: string;
          last_name: string;
          role: string;
          department: string | null;
          type: string;
          start_date: string;
          end_date: string;
        }>(
          `SELECT m.first_name, m.last_name, m.role::text AS role, d.name AS department,
                  t.type::text AS type, to_char(t.start_date, 'YYYY-MM-DD') AS start_date,
                  to_char(t.end_date, 'YYYY-MM-DD') AS end_date
             FROM time_off t
             JOIN staff_members m ON m.id = t.staff_member_id AND m.status = 'ACTIVE'
             LEFT JOIN departments d ON d.id = m.department_id
            WHERE t.end_date >= $1::date AND t.start_date <= $2::date
            ORDER BY t.start_date, m.last_name LIMIT 8`,
          [today, in30],
        ),
        q<{
          day_off: number;
          vacation: number;
          sick: number;
          training: number;
        }>(
          `SELECT coalesce(sum(d) FILTER (WHERE type = 'DAY_OFF'), 0)::int AS day_off,
                  coalesce(sum(d) FILTER (WHERE type = 'VACATION'), 0)::int AS vacation,
                  coalesce(sum(d) FILTER (WHERE type = 'SICK_LEAVE'), 0)::int AS sick,
                  coalesce(sum(d) FILTER (WHERE type = 'TRAINING'), 0)::int AS training
             FROM (SELECT type,
                          least(end_date, $2::date) - greatest(start_date, $1::date) + 1 AS d
                     FROM time_off
                    WHERE end_date >= $1::date AND start_date <= $2::date) t`,
          [yearStart, `${today.slice(0, 4)}-12-31`],
        ),
        q<{ weekday: number; hours: string; doctors: number }>(
          `SELECT s.day_of_week::int AS weekday,
                  round(sum(extract(epoch FROM s.end_time - s.start_time) / 3600)::numeric, 1)::text AS hours,
                  count(DISTINCT s.staff_member_id)::int AS doctors
             FROM doctor_schedules s
             JOIN staff_members m ON m.id = s.staff_member_id AND m.status = 'ACTIVE'
            WHERE s.is_active
            GROUP BY 1`,
        ),
      ]);

    const byRole = zeroRoles();
    for (const r of roles) byRole[r.role as keyof RoleCounts] = r.n;

    const deptMap = new Map<
      string,
      { name: string; code: string; total: number } & RoleCounts
    >();
    for (const r of departments) {
      const d = deptMap.get(r.code) ?? {
        name: r.name,
        code: r.code,
        total: 0,
        ...zeroRoles(),
      };
      d[r.role as keyof RoleCounts] += r.n;
      d.total += r.n;
      deptMap.set(r.code, d);
    }

    const hireOf = new Map(hires.map((h) => [h.month, h.n]));
    const [y, m] = today.split('-').map(Number);
    const months = Array.from({ length: 12 }, (_, i) => {
      const key = new Date(Date.UTC(y, m - 12 + i, 1))
        .toISOString()
        .slice(0, 7);
      return { month: key, count: hireOf.get(key) ?? 0 };
    });
    const coverOf = new Map(coverage.map((c) => [c.weekday, c]));

    return {
      totals: {
        active: totals.active,
        invited: totals.invited,
        deactivated: totals.deactivated,
        awayToday: totals.away,
      },
      byRole,
      departments: [...deptMap.values()].sort((a, b) => b.total - a.total),
      hires: months,
      upcomingTimeOff: timeOff.map((t) => ({
        name: `${t.first_name} ${t.last_name}`,
        role: t.role,
        department: t.department,
        type: t.type,
        startDate: t.start_date,
        endDate: t.end_date,
      })),
      timeOffDays: {
        DAY_OFF: days.day_off,
        VACATION: days.vacation,
        SICK_LEAVE: days.sick,
        TRAINING: days.training,
      },
      coverage: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
        weekday,
        hours: Number(coverOf.get(weekday)?.hours ?? 0),
        doctors: coverOf.get(weekday)?.doctors ?? 0,
      })),
    };
  }
}
