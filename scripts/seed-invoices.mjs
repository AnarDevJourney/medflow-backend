#!/usr/bin/env node
// Demo invoices for the demo visits (phase 9.5). seed-records.mjs writes
// its closed visits by SQL, so no encounter.closed event ever reached
// billing — this script bills them the way the consumer would (visit line
// by type + department with fallbacks, one line per lab test, today's
// prices) and gives them a believable life by age:
//   • older than 45 days — paid (one or two payments, cash / card / transfer)
//   • 25–45 days         — mostly paid, some partly paid
//   • 12–25 days         — issued, a few already overdue
//   • newer              — drafts and freshly issued ones
// About one in eight gets a small discount. No events (nothing "happens"
// now): no history lines, notifications or receipt emails.
// Re-runnable: invoices of the demo visits are replaced. Deterministic
// choices (hash of the visit).
//
// Usage (after seed-records.mjs): node scripts/seed-invoices.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const SEED_ID = '5eed0000-0000-4000-8000-0000000d3a05'; // seed-records marker
const DAY = 86_400_000;

const psql = (db, sql) =>
  execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'medflow', '-d', db, '-tAq', '-v', 'ON_ERROR_STOP=1'],
    { encoding: 'utf8', input: sql, maxBuffer: 64 * 1024 * 1024 },
  ).trim();
const rows = (db, sql) => JSON.parse(psql(db, `SELECT coalesce(json_agg(t), '[]') FROM (${sql}) t;`) || '[]');
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const hash01 = (key) => parseInt(createHash('sha1').update(key).digest('hex').slice(0, 8), 16) / 2 ** 32;
const pick = (key, list) => list[Math.floor(hash01(key) * list.length)];
const cents = (v) => Math.round(Number(v) * 100);
const money = (c) => (c / 100).toFixed(2);
const clinicDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(d);
const iso = (ms) => new Date(ms).toISOString();

// ── demo visits ────────────────────────────────────────────────────────────
const apptIds = rows('appointment_db', `SELECT id FROM appointments WHERE created_by = '${SEED_ID}'`).map((r) => r.id);
if (apptIds.length === 0) throw new Error('No demo visits — run scripts/seed-records.mjs first');
const list = apptIds.map(q).join(',');
const visits = rows(
  'record_db',
  `SELECT id, appointment_id, patient_id, patient_name, patient_mrn, patient_email, doctor_name,
          department_name, department_code, appointment_type, closed_at
   FROM encounters WHERE appointment_id IN (${list}) AND status = 'CLOSED' ORDER BY closed_at`,
);
const labs = rows(
  'record_db',
  `SELECT encounter_id, test_code FROM lab_orders
   WHERE encounter_id IN (SELECT id FROM encounters WHERE appointment_id IN (${list}))
     AND status <> 'CANCELLED' ORDER BY created_at`,
);
const catalog = new Map(
  rows('billing_db', `SELECT code, name, price::text AS price FROM service_catalog WHERE is_active`).map((s) => [s.code, s]),
);
const staff = rows(
  'staff_db',
  `SELECT user_id AS id, first_name || ' ' || last_name AS name, role FROM staff_members
   WHERE role IN ('ACCOUNTANT', 'RECEPTIONIST') AND status <> 'DEACTIVATED' ORDER BY user_id LIMIT 6`,
);
const cashiers = staff.length ? staff : [{ id: SEED_ID, name: 'Kassa' }];

// ── replace the previous run ───────────────────────────────────────────────
const encIds = visits.map((v) => q(v.id)).join(',');
if (encIds) {
  psql(
    'billing_db',
    `DELETE FROM payments WHERE invoice_id IN (SELECT id FROM invoices WHERE encounter_id IN (${encIds}));
     DELETE FROM invoices WHERE encounter_id IN (${encIds});`,
  );
}

// ── build ──────────────────────────────────────────────────────────────────
const prefix = { FOLLOW_UP: 'FOLLOWUP', CHECK_UP: 'CHECKUP' };
const sql = [];
const counts = { DRAFT: 0, ISSUED: 0, PARTIALLY_PAID: 0, PAID: 0, overdue: 0, payments: 0 };
const now = Date.now();
for (const v of visits) {
  const key = v.id;
  const closed = Date.parse(v.closed_at);
  const age = (now - closed) / DAY;
  const p = prefix[v.appointment_type] ?? 'CONSULT';
  const visit = catalog.get(`${p}-${v.department_code}`) ?? catalog.get(`${p}-DEFAULT`);
  const lines = [
    ...(visit ? [visit] : []),
    ...labs.filter((l) => l.encounter_id === v.id).map((l) => catalog.get(`LAB-${l.test_code}`)).filter(Boolean),
  ];
  if (lines.length === 0) continue;
  const subtotal = lines.reduce((s, l) => s + cents(l.price), 0);
  const discount = hash01(`${key}|disc`) < 0.125 ? Math.round(subtotal * 0.1) : 0;
  const total = subtotal - discount;

  // its life by age
  let status;
  if (age > 45) status = 'PAID';
  else if (age > 25) status = hash01(`${key}|s`) < 0.75 ? 'PAID' : 'PARTIALLY_PAID';
  else if (age > 12) status = hash01(`${key}|s`) < 0.8 ? 'ISSUED' : 'PARTIALLY_PAID';
  else status = hash01(`${key}|s`) < 0.5 ? 'DRAFT' : 'ISSUED';

  const issued = status === 'DRAFT' ? null : closed + Math.round((1 + hash01(`${key}|i`) * 40) * 3_600_000);
  const due = issued ? clinicDay(new Date(issued + 14 * DAY)) : null;
  const payments = [];
  if (status === 'PAID' || status === 'PARTIALLY_PAID') {
    const split = status === 'PARTIALLY_PAID' || hash01(`${key}|split`) < 0.25;
    const first = split ? Math.round(total * (status === 'PAID' ? 0.5 : 0.4)) : total;
    const firstAt = issued + Math.round((0.1 + hash01(`${key}|p1`) * 3) * DAY);
    payments.push({ amount: first, at: firstAt, method: pick(`${key}|m1`, ['CASH', 'CASH', 'CARD', 'CARD', 'BANK_TRANSFER']) });
    if (status === 'PAID' && split) {
      payments.push({
        amount: total - first,
        at: Math.min(now - 3_600_000, firstAt + Math.round((2 + hash01(`${key}|p2`) * 8) * DAY)),
        method: pick(`${key}|m2`, ['CASH', 'CARD']),
      });
    }
  }
  const paid = payments.reduce((s, x) => s + x.amount, 0);
  counts[status]++;
  if (due && status !== 'PAID' && due < clinicDay(new Date())) counts.overdue++;

  const ctes = [
    `inv AS (
      INSERT INTO invoices (invoice_number, encounter_id, appointment_id, patient_id, patient_name, patient_mrn,
        patient_email, doctor_name, department_name, status, subtotal, discount_amount, total, paid_amount,
        issued_at, due_date, created_at, updated_at)
      VALUES ('INV-' || to_char(${q(iso(closed))}::timestamptz AT TIME ZONE 'Asia/Baku', 'YYYY') || '-' || lpad(nextval('invoice_number_seq')::text, 6, '0'),
        ${q(v.id)}, ${q(v.appointment_id)}, ${q(v.patient_id)}, ${q(v.patient_name)}, ${q(v.patient_mrn)},
        ${q(v.patient_email)}, ${q(v.doctor_name)}, ${q(v.department_name)}, '${status}', ${money(subtotal)}, ${money(discount)},
        ${money(total)}, ${money(paid)}, ${q(issued && iso(issued))}, ${q(due)}, ${q(iso(closed))},
        ${q(iso(payments.at(-1)?.at ?? issued ?? closed))})
      RETURNING id)`,
    ...lines.map(
      (l, i) => `l${i} AS (
      INSERT INTO invoice_items (invoice_id, service_code, description, quantity, unit_price, created_at)
      SELECT id, ${q(l.code)}, ${q(l.name)}, 1, ${l.price}, ${q(iso(closed + i * 1000))} FROM inv)`,
    ),
    ...payments.map((x, i) => {
      const who = pick(`${key}|who${i}`, cashiers);
      const ref =
        x.method === 'CASH'
          ? null
          : `${x.method === 'CARD' ? 'POS' : 'TRF'} ${Math.floor(hash01(`${key}|r${i}`) * 900000) + 100000}`;
      counts.payments++;
      return `p${i} AS (
      INSERT INTO payments (invoice_id, amount, method, reference, received_by, received_by_name, paid_at)
      SELECT id, ${money(x.amount)}, '${x.method}', ${q(ref)}, ${q(who.id)}, ${q(who.name)}, ${q(iso(x.at))} FROM inv)`;
    }),
  ];
  sql.push(`WITH ${ctes.join(',\n')}\nSELECT 1;`);
}
psql('billing_db', `BEGIN;\n${sql.join('\n')}\nCOMMIT;`);
console.log(
  `Done: ${visits.length} demo visits billed — paid ${counts.PAID}, partly paid ${counts.PARTIALLY_PAID}, ` +
    `issued ${counts.ISSUED} (${counts.overdue} overdue), drafts ${counts.DRAFT}; ${counts.payments} payments`,
);
