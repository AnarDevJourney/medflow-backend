#!/usr/bin/env node
// A "live" clinic day for manual testing (after seed-appointments.mjs):
// for up to two doctors with appointments still ahead today, through the
// gateway as the real people would do it —
//   1st patient: checked in → visit → vitals, diagnosis, prescription,
//                lab orders → closed (billing makes a draft invoice);
//                the nurse has taken one sample
//   2nd patient: checked in → visit in progress, an urgent lab order
//   3rd, 4th   : checked in, waiting for the doctor
// So "My day", the nurse lab queue, notifications, the history and the
// accountant's drafts all have something happening today.
//
// Usage: node scripts/seed-today.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const API = 'http://localhost:3000/api/v1';
const PASSWORD = readFileSync('.env', 'utf8').match(/^SEED_ADMIN_PASSWORD=(.+)$/m)?.[1]?.trim() ?? 'Admin12345';

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const rows = (db, sql) =>
  JSON.parse(
    execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'medflow', '-d', db, '-tAq'], {
      encoding: 'utf8',
      input: `SELECT coalesce(json_agg(t), '[]') FROM (${sql}) t;`,
    }).trim() || '[]',
  );
const flushRateLimit = () =>
  sh('docker', ['compose', 'exec', '-T', 'redis', 'sh', '-c', "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, path, { cookie, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, data: json.data, error: json.error, headers: res.headers };
}
const must = (res, what) => {
  if (res.status >= 300) throw new Error(`${what}: ${res.status} ${JSON.stringify(res.error)}`);
  return res.data;
};
async function login(email) {
  flushRateLimit();
  const res = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  if (res.status !== 200) throw new Error(`login ${email}: ${res.status}`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(new Date());
const people = rows(
  'staff_db',
  `SELECT user_id AS id, email, role, department_id AS dept FROM staff_members WHERE status = 'ACTIVE'`,
);
const desk = await login(people.find((p) => p.role === 'RECEPTIONIST').email);

// Fill today's free slots of the doctors working today (up to 6 each),
// so there is a queue to work with
const patients = rows(
  'patient_db',
  `SELECT id, extract(year from age(date_of_birth))::int < 18 AS child FROM patients WHERE is_active ORDER BY mrn`,
);
const cal = await call('GET', `/appointments/calendar?from=${today}&to=${today}`, { cookie: desk });
for (const d of cal.data?.doctors ?? []) {
  if (!d.days?.[0]?.working) continue;
  const res = await call('GET', `/appointments/availability?doctorId=${d.userId}&date=${today}`, { cookie: desk });
  const free = (res.data?.slots ?? []).filter((x) => x.available).slice(0, 6);
  const pool = patients.filter((x) => x.child === (d.departmentCode === 'PED'));
  let n = 0;
  for (const slot of free) {
    for (let tries = 0; tries < 6; tries++) {
      const patient = pool[Math.floor(Math.random() * pool.length)];
      const r = await call('POST', '/appointments', {
        cookie: desk,
        body: { patientId: patient.id, doctorId: d.userId, startsAt: slot.startsAt, type: 'CONSULTATION', reason: 'Bu günə yazılış' },
      });
      if (r.status === 201) { n++; break; }
      if (r.status !== 409) break;
    }
  }
  if (n) console.log(`  ${d.doctorName}: ${n} more appointment(s) today`);
}

const upcoming = rows(
  'appointment_db',
  `SELECT id, doctor_id, department_code, patient_id, patient_name, starts_at FROM appointments
   WHERE status = 'SCHEDULED' AND (starts_at AT TIME ZONE 'Asia/Baku')::date = '${today}'
   ORDER BY doctor_id, starts_at`,
);
const byDoctor = new Map();
for (const a of upcoming) {
  if (!byDoctor.has(a.doctor_id)) byDoctor.set(a.doctor_id, []);
  byDoctor.get(a.doctor_id).push(a);
}
const doctorIds = [...byDoctor.keys()].filter((id) => byDoctor.get(id).length >= 4).slice(0, 2);
if (doctorIds.length === 0) {
  console.log('No doctor with 4+ appointments left today — nothing to do');
  process.exit(0);
}

const emailOf = (id) => people.find((p) => p.id === id).email;
const meds = new Map(rows('record_db', `SELECT id, name || '|' || form AS k FROM medications`).map((m) => [m.k, m.id]));

// What the doctor writes, by department
const PLAN = {
  PED: {
    complaint: 'Hərarət 38 °C, burun axması, quru öskürək 2 gündür',
    exam: 'Udlaq hiperemiyalıdır. Ağciyərlərdə sərt tənəffüs, xırıltı yoxdur.',
    plan: 'Bol maye, hərarət salıcı, burun yuyulması. 3 gündən sonra kontrol.',
    vitals: { temperatureC: 38.1, heartRate: 112, respiratoryRate: 24, oxygenSaturation: 98, weightKg: 21.4, heightCm: 118 },
    dx: 'J06.9',
    rx: [['Paracetamol|SUSPENSION', '120 mg/5 ml', 'gündə 3 dəfə', 5, 'hərarət 38 °C-dən yuxarı olduqda']],
    labs: ['CBC', 'CRP'],
  },
  DEFAULT: {
    complaint: 'Halsızlıq, baş ağrısı, təzyiqin qalxması',
    exam: 'Ürək tonları ritmik. Ağciyərlərdə vezikulyar tənəffüs. Ödem yoxdur.',
    plan: 'Duzun məhdudlaşdırılması, təzyiq gündəliyi, 2 həftədən sonra kontrol.',
    vitals: { temperatureC: 36.7, systolicBp: 152, diastolicBp: 94, heartRate: 84, respiratoryRate: 16, oxygenSaturation: 97, weightKg: 86.5, heightCm: 176 },
    dx: 'I10',
    rx: [['Amlodipine|TABLET', '5 mg', 'gündə 1 dəfə', 30, 'səhər']],
    labs: ['LIPID', 'GLU'],
  },
};

for (const doctorId of doctorIds) {
  const list = byDoctor.get(doctorId);
  const dept = list[0].department_code;
  const plan = PLAN[dept] ?? PLAN.DEFAULT;
  const doctor = await login(emailOf(doctorId));
  const deptId = people.find((p) => p.id === doctorId).dept;
  const nurseRow = people.find((p) => p.role === 'NURSE' && p.dept === deptId) ?? people.find((p) => p.role === 'NURSE');
  const nurse = await login(nurseRow.email);

  // check in the first four
  for (const a of list.slice(0, 4)) must(await call('PATCH', `/appointments/${a.id}/check-in`, { cookie: desk }), 'check-in');
  await sleep(1500); // appointment → record sync is by event

  // 1st: the whole visit, closed
  const [first, second] = list;
  const v1 = must(await call('POST', '/encounters', { cookie: doctor, body: { appointmentId: first.id } }), 'start visit 1');
  must(await call('POST', `/encounters/${v1.id}/vitals`, { cookie: nurse, body: plan.vitals }), 'vitals 1');
  must(
    await call('PATCH', `/encounters/${v1.id}`, {
      cookie: doctor,
      body: { chiefComplaint: plan.complaint, examinationNotes: plan.exam, treatmentPlan: plan.plan, followUpInDays: 14 },
    }),
    'notes 1',
  );
  must(await call('POST', `/encounters/${v1.id}/diagnoses`, { cookie: doctor, body: { icd10Code: plan.dx, type: 'PRIMARY' } }), 'diagnosis 1');
  const rx = await call('POST', `/encounters/${v1.id}/prescriptions`, {
    cookie: doctor,
    body: {
      items: plan.rx.map(([k, dosage, frequency, durationDays, instructions]) => ({ medicationId: meds.get(k), dosage, frequency, durationDays, instructions })),
      acknowledgeAllergyWarning: true,
    },
  });
  if (rx.status >= 300) console.warn(`  prescription skipped: ${rx.status} ${rx.error?.code}`);
  const labs1 = must(
    await call('POST', `/encounters/${v1.id}/lab-orders`, { cookie: doctor, body: { testCodes: plan.labs, priority: 'ROUTINE', clinicalNotes: 'Müayinə zamanı təyin edildi' } }),
    'labs 1',
  );
  must(await call('PATCH', `/encounters/${v1.id}/close`, { cookie: doctor }), 'close visit 1');
  const order1 = (labs1.labOrders ?? []).find((o) => o.status === 'ORDERED');
  if (order1) must(await call('PATCH', `/lab-orders/${order1.id}/collect`, { cookie: nurse }), 'collect sample');

  // 2nd: visit in progress with an urgent lab order
  const v2 = must(await call('POST', '/encounters', { cookie: doctor, body: { appointmentId: second.id } }), 'start visit 2');
  must(await call('POST', `/encounters/${v2.id}/vitals`, { cookie: nurse, body: plan.vitals }), 'vitals 2');
  must(await call('PATCH', `/encounters/${v2.id}`, { cookie: doctor, body: { chiefComplaint: plan.complaint } }), 'notes 2');
  must(
    await call('POST', `/encounters/${v2.id}/lab-orders`, { cookie: doctor, body: { testCodes: ['CBC'], priority: 'URGENT', clinicalNotes: 'Təcili: iltihab şübhəsi' } }),
    'labs 2',
  );
  console.log(`Today, ${dept}: ${first.patient_name} (visit closed), ${second.patient_name} (in progress), 2 waiting`);
}
flushRateLimit();
