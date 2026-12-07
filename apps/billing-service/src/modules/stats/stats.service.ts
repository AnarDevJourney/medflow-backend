import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException, ErrorCode } from '@medflow/common';

export interface RevenueStats {
  from: string;
  to: string;
  // money taken in the period, by method; the period before for comparison
  collected: string;
  collectedPrevious: string;
  paymentCount: number;
  byMethod: { CASH: string; CARD: string; BANK_TRANSFER: string };
  // invoices issued in the period
  invoiced: string;
  issuedCount: number;
  // now
  outstanding: { amount: string; count: number };
  overdue: { amount: string; count: number };
  drafts: { amount: string; count: number };
  // the last 12 months, oldest first, zeros included
  monthly: { month: string; amount: string }[];
  // every day of the period (at most 92), zeros included
  daily: { date: string; amount: string }[];
  // what was billed most in the period (issued, not cancelled)
  topServices: {
    code: string;
    name: string;
    nameAz: string | null;
    nameRu: string | null;
    count: number;
    amount: string;
  }[];
  // Dashboard additions
  // invoices created in the period by their status now
  invoiceStatus: Record<
    'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED',
    number
  >;
  // money taken in the period, by the invoice's department
  byDepartment: { name: string; amount: string; count: number }[];
  // what is still owed now, by days past the due date
  aging: {
    bucket: '0' | '1-30' | '31-60' | '61-90' | '90+';
    amount: string;
    count: number;
  }[];
  discounts: { amount: string; count: number }; // issued in the period
  avgDaysToPay: number | null; // issue → paid in full, paid in the period
  averageInvoice: string; // issued in the period
}

const TZ = 'Asia/Baku';
const MAX_DAYS = 92;
const clinicDay = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const start = (day: string) => new Date(`${day}T00:00:00+04:00`);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000,
  );
const money = (v: string | number | null) => Number(v ?? 0).toFixed(2);

// DOC 9.2 — revenue for admins and accountants (billing.stats). Money
// sums come from payments (what was really taken) and invoices (what was
// billed / is still owed). Clinic days, Asia/Baku.
@Injectable()
export class StatsService {
  constructor(private readonly dataSource: DataSource) {}

  async revenue(from?: string, to?: string): Promise<RevenueStats> {
    const today = clinicDay();
    const end = to ?? today;
    const begin = from ?? `${today.slice(0, 7)}-01`;
    if (begin > end) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'from must not be after to',
        {
          field: 'from',
        },
      );
    }
    const length = daysBetween(begin, end) + 1;
    if (length > 366) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'At most one year',
        {
          field: 'from',
        },
      );
    }
    const range = [start(begin), start(addDays(end, 1))];
    const previous = [start(addDays(begin, -length)), start(begin)];
    const q = <T>(sql: string, params: unknown[]) =>
      this.dataSource.query<T[]>(sql, params);

    const [[paid], [prev], methods, [issued], [now], monthly, daily, top] =
      await Promise.all([
        q<{ amount: string; count: number }>(
          `SELECT coalesce(sum(amount), 0)::text AS amount, count(*)::int AS count
         FROM payments WHERE paid_at >= $1 AND paid_at < $2`,
          range,
        ),
        q<{ amount: string }>(
          `SELECT coalesce(sum(amount), 0)::text AS amount FROM payments WHERE paid_at >= $1 AND paid_at < $2`,
          previous,
        ),
        q<{ method: string; amount: string }>(
          `SELECT method, sum(amount)::text AS amount FROM payments
         WHERE paid_at >= $1 AND paid_at < $2 GROUP BY method`,
          range,
        ),
        q<{ amount: string; count: number }>(
          `SELECT coalesce(sum(total), 0)::text AS amount, count(*)::int AS count FROM invoices
         WHERE issued_at >= $1 AND issued_at < $2 AND status <> 'CANCELLED'`,
          range,
        ),
        q<{
          out_amount: string;
          out_count: number;
          over_amount: string;
          over_count: number;
          draft_amount: string;
          draft_count: number;
        }>(
          `SELECT coalesce(sum(total - paid_amount) FILTER (WHERE status IN ('ISSUED','PARTIALLY_PAID')), 0)::text AS out_amount,
                count(*) FILTER (WHERE status IN ('ISSUED','PARTIALLY_PAID'))::int AS out_count,
                coalesce(sum(total - paid_amount) FILTER (WHERE status IN ('ISSUED','PARTIALLY_PAID') AND due_date < $1), 0)::text AS over_amount,
                count(*) FILTER (WHERE status IN ('ISSUED','PARTIALLY_PAID') AND due_date < $1)::int AS over_count,
                coalesce(sum(total) FILTER (WHERE status = 'DRAFT'), 0)::text AS draft_amount,
                count(*) FILTER (WHERE status = 'DRAFT')::int AS draft_count
         FROM invoices`,
          [today],
        ),
        q<{ month: string; amount: string }>(
          `SELECT to_char(paid_at AT TIME ZONE '${TZ}', 'YYYY-MM') AS month, sum(amount)::text AS amount
         FROM payments WHERE paid_at >= $1 GROUP BY 1`,
          [start(`${addDays(`${today.slice(0, 7)}-15`, -330).slice(0, 7)}-01`)],
        ),
        q<{ day: string; amount: string }>(
          `SELECT to_char(paid_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS day, sum(amount)::text AS amount
         FROM payments WHERE paid_at >= $1 AND paid_at < $2 GROUP BY 1`,
          range,
        ),
        q<{
          code: string;
          name: string;
          name_az: string | null;
          name_ru: string | null;
          count: number;
          amount: string;
        }>(
          `SELECT i.service_code AS code, min(i.description) AS name, s.name_az, s.name_ru,
                sum(i.quantity)::int AS count, sum(i.line_total)::text AS amount
         FROM invoice_items i
         JOIN invoices v ON v.id = i.invoice_id
         LEFT JOIN service_catalog s ON s.code = i.service_code
         WHERE v.issued_at >= $1 AND v.issued_at < $2 AND v.status <> 'CANCELLED'
         GROUP BY i.service_code, s.name_az, s.name_ru
         ORDER BY sum(i.line_total) DESC, i.service_code
         LIMIT 8`,
          range,
        ),
      ]);

    const [statusRows, departments, aging, [extra]] = await Promise.all([
      q<{ status: string; n: number }>(
        `SELECT status::text, count(*)::int AS n FROM invoices
          WHERE created_at >= $1 AND created_at < $2 GROUP BY 1`,
        range,
      ),
      q<{ name: string | null; amount: string; n: number }>(
        `SELECT v.department_name AS name, sum(p.amount)::text AS amount, count(*)::int AS n
           FROM payments p JOIN invoices v ON v.id = p.invoice_id
          WHERE p.paid_at >= $1 AND p.paid_at < $2
          GROUP BY 1 ORDER BY sum(p.amount) DESC`,
        range,
      ),
      q<{ bucket: string; amount: string; n: number }>(
        `SELECT CASE WHEN due_date IS NULL OR due_date >= $1::date THEN '0'
                     WHEN $1::date - due_date <= 30 THEN '1-30'
                     WHEN $1::date - due_date <= 60 THEN '31-60'
                     WHEN $1::date - due_date <= 90 THEN '61-90'
                     ELSE '90+' END AS bucket,
                sum(total - paid_amount)::text AS amount, count(*)::int AS n
           FROM invoices WHERE status IN ('ISSUED','PARTIALLY_PAID') GROUP BY 1`,
        [today],
      ),
      q<{
        discount: string;
        discounted: number;
        days: string | null;
        average: string | null;
      }>(
        `SELECT coalesce(sum(discount_amount) FILTER (WHERE issued_at >= $1 AND issued_at < $2
                                                       AND status <> 'CANCELLED'), 0)::text AS discount,
                count(*) FILTER (WHERE discount_amount > 0 AND issued_at >= $1 AND issued_at < $2
                                   AND status <> 'CANCELLED')::int AS discounted,
                (SELECT round(avg(extract(epoch FROM last_paid - issued_at) / 86400)::numeric, 1)::text
                   FROM (SELECT v.issued_at, max(p.paid_at) AS last_paid
                           FROM invoices v JOIN payments p ON p.invoice_id = v.id
                          WHERE v.status = 'PAID' GROUP BY v.id, v.issued_at) t
                  WHERE last_paid >= $1 AND last_paid < $2) AS days,
                avg(total) FILTER (WHERE issued_at >= $1 AND issued_at < $2
                                     AND status <> 'CANCELLED')::text AS average
           FROM invoices`,
        range,
      ),
    ]);
    const invoiceStatus = {
      DRAFT: 0,
      ISSUED: 0,
      PARTIALLY_PAID: 0,
      PAID: 0,
      CANCELLED: 0,
    };
    for (const r of statusRows)
      invoiceStatus[r.status as keyof typeof invoiceStatus] = r.n;
    const agingOf = new Map(aging.map((a) => [a.bucket, a]));

    const byMethod = { CASH: '0.00', CARD: '0.00', BANK_TRANSFER: '0.00' };
    for (const m of methods)
      byMethod[m.method as keyof typeof byMethod] = money(m.amount);

    // 12 months ending with this one
    const monthOf = new Map(monthly.map((m) => [m.month, m.amount]));
    const months: { month: string; amount: string }[] = [];
    const [y, mo] = today.split('-').map(Number);
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(y, mo - 1 - i, 1));
      const key = d.toISOString().slice(0, 7);
      months.push({ month: key, amount: money(monthOf.get(key) ?? 0) });
    }
    const dayOf = new Map(daily.map((d) => [d.day, d.amount]));
    const days = Array.from({ length: Math.min(length, MAX_DAYS) }, (_, i) => {
      const date = addDays(end, -(Math.min(length, MAX_DAYS) - 1) + i);
      return { date, amount: money(dayOf.get(date) ?? 0) };
    });

    return {
      from: begin,
      to: end,
      collected: money(paid.amount),
      collectedPrevious: money(prev.amount),
      paymentCount: paid.count,
      byMethod,
      invoiced: money(issued.amount),
      issuedCount: issued.count,
      outstanding: { amount: money(now.out_amount), count: now.out_count },
      overdue: { amount: money(now.over_amount), count: now.over_count },
      drafts: { amount: money(now.draft_amount), count: now.draft_count },
      monthly: months,
      daily: days,
      topServices: top.map((t) => ({
        code: t.code,
        name: t.name,
        nameAz: t.name_az,
        nameRu: t.name_ru,
        count: t.count,
        amount: money(t.amount),
      })),
      invoiceStatus,
      byDepartment: departments.map((d) => ({
        name: d.name ?? '—',
        amount: money(d.amount),
        count: d.n,
      })),
      aging: (['0', '1-30', '31-60', '61-90', '90+'] as const).map(
        (bucket) => ({
          bucket,
          amount: money(agingOf.get(bucket)?.amount ?? 0),
          count: agingOf.get(bucket)?.n ?? 0,
        }),
      ),
      discounts: { amount: money(extra.discount), count: extra.discounted },
      avgDaysToPay: extra.days === null ? null : Number(extra.days),
      averageInvoice: money(extra.average),
    };
  }
}
