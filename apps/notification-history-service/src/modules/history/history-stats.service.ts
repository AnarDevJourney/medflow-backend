import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  addClinicDays,
  CLINIC_TZ,
  clinicDay,
  clinicMidnight,
  daysFromTo,
  percent,
  resolveStatsRange,
  type StatsRangeQueryDto,
} from '@medflow/common';

// GET /history/stats (history.stats) — system activity on the dashboard:
// the audit log, emails and in-app notifications. Counts only.
export interface HistoryStats {
  from: string;
  to: string;
  totals: { events: number; eventsPrevious: number; actors: number };
  // every day of the last 26 weeks (Monday-aligned), independent of the period
  calendar: { date: string; count: number }[];
  bySource: { source: string; count: number }[];
  byRole: { role: string; count: number }[]; // SYSTEM = no actor
  topActors: { name: string; role: string | null; count: number }[];
  hourly: { hour: number; count: number }[];
  emails: {
    byStatus: { QUEUED: number; SENT: number; FAILED: number };
    byTemplate: { template: string; count: number }[];
    daily: { date: string; sent: number; failed: number }[];
  };
  notifications: {
    total: number;
    urgent: number;
    readRate: number | null;
    byType: { type: string; count: number }[];
  };
}

@Injectable()
export class HistoryStatsService {
  constructor(private readonly dataSource: DataSource) {}

  async stats(query: StatsRangeQueryDto): Promise<HistoryStats> {
    const range = resolveStatsRange(query);
    const p = [range.start, range.end];
    const tz = CLINIC_TZ;
    const q = <T>(sql: string, params: unknown[] = p) =>
      this.dataSource.query<T[]>(sql, params);

    // 26 full weeks ending with this week's Sunday
    const today = clinicDay();
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
    const calendarTo = addClinicDays(today, 7 - weekday);
    const calendarFrom = addClinicDays(calendarTo, -26 * 7 + 1);
    const inRange = 'occurred_at >= $1 AND occurred_at < $2';

    const [
      [totals],
      [previous],
      calendar,
      sources,
      roles,
      actors,
      hourly,
      emailStatus,
      templates,
      emailDaily,
      [notes],
      types,
    ] = await Promise.all([
      q<{ events: number; actors: number }>(
        `SELECT count(*)::int AS events, count(DISTINCT actor_id)::int AS actors
           FROM action_history WHERE ${inRange}`,
      ),
      q<{ events: number }>(
        `SELECT count(*)::int AS events FROM action_history WHERE ${inRange}`,
        [range.previousStart, range.previousEnd],
      ),
      q<{ day: string; n: number }>(
        `SELECT to_char(occurred_at AT TIME ZONE '${tz}', 'YYYY-MM-DD') AS day, count(*)::int AS n
           FROM action_history WHERE ${inRange} GROUP BY 1`,
        [
          clinicMidnight(calendarFrom),
          clinicMidnight(addClinicDays(calendarTo, 1)),
        ],
      ),
      q<{ source: string; n: number }>(
        `SELECT source, count(*)::int AS n FROM action_history WHERE ${inRange}
          GROUP BY 1 ORDER BY n DESC`,
      ),
      q<{ role: string; n: number }>(
        `SELECT coalesce(actor_role, 'SYSTEM') AS role, count(*)::int AS n
           FROM action_history WHERE ${inRange} GROUP BY 1 ORDER BY n DESC`,
      ),
      q<{ name: string; role: string | null; n: number }>(
        `SELECT max(actor_name) AS name, max(actor_role) AS role, count(*)::int AS n
           FROM action_history WHERE ${inRange} AND actor_id IS NOT NULL
          GROUP BY actor_id ORDER BY n DESC, name LIMIT 5`,
      ),
      q<{ hour: number; n: number }>(
        `SELECT extract(hour FROM occurred_at AT TIME ZONE '${tz}')::int AS hour, count(*)::int AS n
           FROM action_history WHERE ${inRange} GROUP BY 1`,
      ),
      q<{ status: string; n: number }>(
        `SELECT status::text, count(*)::int AS n FROM email_logs
          WHERE created_at >= $1 AND created_at < $2 GROUP BY 1`,
      ),
      q<{ template: string; n: number }>(
        `SELECT template, count(*)::int AS n FROM email_logs
          WHERE created_at >= $1 AND created_at < $2
          GROUP BY 1 ORDER BY n DESC, template LIMIT 6`,
      ),
      q<{ day: string; sent: number; failed: number }>(
        `SELECT to_char(created_at AT TIME ZONE '${tz}', 'YYYY-MM-DD') AS day,
                count(*) FILTER (WHERE status = 'SENT')::int AS sent,
                count(*) FILTER (WHERE status = 'FAILED')::int AS failed
           FROM email_logs WHERE created_at >= $1 AND created_at < $2 GROUP BY 1`,
      ),
      q<{ total: number; urgent: number; read: number }>(
        `SELECT count(*)::int AS total, count(*) FILTER (WHERE is_urgent)::int AS urgent,
                count(*) FILTER (WHERE is_read)::int AS read
           FROM notifications WHERE created_at >= $1 AND created_at < $2`,
      ),
      q<{ type: string; n: number }>(
        `SELECT type, count(*)::int AS n FROM notifications
          WHERE created_at >= $1 AND created_at < $2
          GROUP BY 1 ORDER BY n DESC, type LIMIT 6`,
      ),
    ]);

    const calOf = new Map(calendar.map((c) => [c.day, c.n]));
    const hourOf = new Map(hourly.map((h) => [h.hour, h.n]));
    const emailOf = new Map(emailDaily.map((d) => [d.day, d]));
    const byStatus = { QUEUED: 0, SENT: 0, FAILED: 0 };
    for (const r of emailStatus)
      byStatus[r.status as keyof typeof byStatus] = r.n;

    return {
      from: range.from,
      to: range.to,
      totals: {
        events: totals.events,
        eventsPrevious: previous.events,
        actors: totals.actors,
      },
      calendar: daysFromTo(calendarFrom, calendarTo).map((date) => ({
        date,
        count: calOf.get(date) ?? 0,
      })),
      bySource: sources.map((s) => ({ source: s.source, count: s.n })),
      byRole: roles.map((r) => ({ role: r.role, count: r.n })),
      topActors: actors.map((a) => ({
        name: a.name,
        role: a.role,
        count: a.n,
      })),
      hourly: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        count: hourOf.get(hour) ?? 0,
      })),
      emails: {
        byStatus,
        byTemplate: templates.map((t) => ({
          template: t.template,
          count: t.n,
        })),
        daily: range.days.map((date) => ({
          date,
          sent: emailOf.get(date)?.sent ?? 0,
          failed: emailOf.get(date)?.failed ?? 0,
        })),
      },
      notifications: {
        total: notes.total,
        urgent: notes.urgent,
        readRate: percent(notes.read, notes.total),
        byType: types.map((t) => ({ type: t.type, count: t.n })),
      },
    };
  }
}
