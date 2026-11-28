#!/usr/bin/env node
// Demo medical history for local development (phase 8.5): closed visits of
// the last 12 months, so the patient's "Medical history" tab, the trend
// charts and the clinical statistics have something to show.
//   • ~40 % of the active patients, 1–4 visits each, with the active doctors
//     (a doctor with a department). Each patient gets one story that fits
//     the doctor's department (hypertension, diabetes, migraine, back pain …)
//     and the visits follow it: blood pressure / sugar / cholesterol improve,
//     drugs are continued or changed, lab results move towards normal.
//   • Rows go in by SQL (the API refuses past times): COMPLETED appointments
//     + CLOSED visits with vitals, diagnoses, prescriptions and lab orders
//     with results. No events — nothing "happens" now, so no history lines,
//     notifications or invoices for them.
//   • The latest visit of a patient is recent (1–6 weeks ago), so some
//     prescriptions are still running ("active medications").
// Re-runnable: every row it made is found by its marker (appointments
// created_by = SEED_ID) and replaced. Deterministic choices (hash of the
// patient), so a second run builds the same history.
//
// Usage (Docker stack running, patients seeded): node scripts/seed-records.mjs
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';

const SEED_ID = '5eed0000-0000-4000-8000-0000000d3a05';
const PATIENT_SHARE = 0.4;

// ── helpers ─────────────────────────────────────────────────────────────────
const psql = (db, sql) =>
  execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'medflow', '-d', db, '-tAq', '-v', 'ON_ERROR_STOP=1'],
    { encoding: 'utf8', input: sql, maxBuffer: 64 * 1024 * 1024 },
  ).trim();
const rows = (db, sql) => {
  const out = psql(db, `SELECT coalesce(json_agg(t), '[]') FROM (${sql}) t;`);
  return JSON.parse(out || '[]');
};
const q = (v) =>
  v === null || v === undefined
    ? 'NULL'
    : typeof v === 'number' || typeof v === 'boolean'
      ? String(v)
      : `'${String(v).replace(/'/g, "''")}'`;
const hash01 = (key) =>
  parseInt(createHash('sha1').update(key).digest('hex').slice(0, 8), 16) / 2 ** 32;
const pick = (key, list) => list[Math.floor(hash01(key) * list.length)];
const between = (key, lo, hi) => lo + hash01(key) * (hi - lo);
const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
const DAY = 86_400_000;
const MIN = 60_000;

// A weekday at a clinic time (Asia/Baku = UTC+4), `daysAgo` days back
function visitTime(key, daysAgo) {
  const d = new Date(Date.now() - daysAgo * DAY);
  while ([0, 6].includes(d.getUTCDay())) d.setTime(d.getTime() - DAY);
  const day = d.toISOString().slice(0, 10);
  const minutes = 9 * 60 + Math.floor(hash01(`${key}|t`) * 16) * 30; // 09:00–16:30
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return new Date(`${day}T${hh}:${mm}:00+04:00`);
}

// ── stories ────────────────────────────────────────────────────────────────
// progress p: 0 = first visit, 1 = the latest one (things got better).
// rx: [medication name, form, dosage, frequency (az), days, instructions?]
const lerp = (a, b, p) => a + (b - a) * p;
const STORIES = {
  CARD: [
    {
      key: 'hypertension',
      dx: ['I10'],
      complaint: 'Baş ağrısı, ensə nahiyəsində ağırlıq, təzyiqin qalxması',
      exam: (p) => `Ürək tonları ritmik. Ödem yoxdur. AT ${p < 0.5 ? 'yüksək' : 'nəzarətdə'}.`,
      plan: 'Duzun məhdudlaşdırılması, gündəlik təzyiq ölçümü, müalicənin davamı.',
      vitals: (p) => ({ sys: lerp(166, 128, p), dia: lerp(102, 82, p), hr: lerp(84, 72, p) }),
      rx: (p) => [
        ['Amlodipine', 'TABLET', '5 mg', 'gündə 1 dəfə', 30, 'səhər'],
        ...(p > 0.3 ? [['Lisinopril', 'TABLET', '10 mg', 'gündə 1 dəfə', 30, null]] : []),
      ],
      labs: (p) => (p === 0 ? { LIPID: { TCHOL: 6.1, LDL: 3.9, HDL: 1.2, TG: 1.9 }, CREA: { CREA: 88 } } : p === 1 ? { CREA: { CREA: 92 } } : {}),
      followUp: 30,
    },
    {
      key: 'chd',
      dx: ['I25.1', 'E78.5'],
      complaint: 'Fiziki yükdə döş qəfəsində sıxılma, təngnəfəslik',
      exam: () => 'Ürək tonları boğuq, ritmik. Ağciyərlərdə vezikulyar tənəffüs.',
      plan: 'Statin, antiaqreqant, beta-blokator. Fiziki aktivlik tədricən artırılsın.',
      vitals: (p) => ({ sys: lerp(148, 126, p), dia: lerp(92, 78, p), hr: lerp(88, 64, p) }),
      rx: () => [
        ['Atorvastatin', 'TABLET', '20 mg', 'gündə 1 dəfə', 30, 'axşam'],
        ['Acetylsalicylic acid', 'TABLET', '100 mg', 'gündə 1 dəfə', 30, 'yeməkdən sonra'],
        ['Bisoprolol', 'TABLET', '5 mg', 'gündə 1 dəfə', 30, null],
      ],
      labs: (p) => ({
        LIPID: { TCHOL: lerp(6.8, 4.6, p), LDL: lerp(4.6, 2.4, p), HDL: lerp(0.9, 1.2, p), TG: lerp(2.3, 1.5, p) },
        ...(p === 0 ? { ALT: { ALT: 31 } } : {}),
      }),
      followUp: 60,
    },
    {
      key: 'diabetes',
      dx: ['E11.9', 'I10'],
      complaint: 'Ağız quruluğu, tez-tez sidiyə getmə, halsızlıq',
      exam: () => 'Dəri təmiz. Ayaqlarda nəbz qorunub. Çəki artıqdır.',
      plan: 'Pəhriz, gündəlik gəzinti, metformin. Qan şəkərinin evdə ölçülməsi.',
      vitals: (p) => ({ sys: lerp(146, 130, p), dia: lerp(90, 82, p), hr: lerp(80, 74, p), weightDelta: lerp(0, -5, p) }),
      rx: (p) => [
        ['Metformin', 'TABLET', p < 0.5 ? '850 mg' : '1000 mg', 'gündə 2 dəfə', 30, 'yeməklə'],
        ['Lisinopril', 'TABLET', '10 mg', 'gündə 1 dəfə', 30, null],
      ],
      labs: (p) => ({ GLU: { GLU: lerp(9.1, 6.1, p) }, HBA1C: { HBA1C: lerp(8.6, 6.6, p) }, ...(p === 0 ? { CREA: { CREA: 79 } } : {}) }),
      followUp: 90,
    },
    {
      key: 'anemia',
      dx: ['D64.9'],
      complaint: 'Halsızlıq, tez yorulma, baş gicəllənməsi',
      exam: () => 'Dəri və selikli qişalar solğun. Ürək zirvəsində yumşaq sistolik küy.',
      plan: 'Dəmir preparatı, qırmızı ət və paxlalılar. Bir aydan sonra qan analizi.',
      vitals: (p) => ({ sys: lerp(108, 118, p), dia: lerp(68, 74, p), hr: lerp(96, 76, p) }),
      rx: () => [['Ferrous sulfate', 'TABLET', '100 mg', 'gündə 2 dəfə', 30, 'yeməkdən 1 saat əvvəl']],
      labs: (p) => ({ CBC: { WBC: 6.4, RBC: lerp(3.6, 4.4, p), HGB: lerp(9.6, 12.8, p), HCT: lerp(30, 38.5, p), PLT: 285 } }),
      followUp: 30,
    },
    {
      key: 'palpitations',
      dx: ['R00.0'],
      complaint: 'Ürəkdöyünmə, narahatlıq hissi',
      exam: () => 'Taxikardiya, ritm düzgündür. Qalxanabənzər vəzi böyüməyib.',
      plan: 'Kofeinin azaldılması, beta-blokator, EKQ nəzarəti.',
      vitals: (p) => ({ sys: lerp(132, 122, p), dia: lerp(84, 78, p), hr: lerp(112, 74, p) }),
      rx: () => [['Bisoprolol', 'TABLET', '2.5 mg', 'gündə 1 dəfə', 30, 'səhər']],
      labs: (p) => (p === 0 ? { TSH: { TSH: 1.9 }, CBC: { WBC: 7.1, RBC: 4.7, HGB: 14.2, HCT: 42, PLT: 240 } } : {}),
      followUp: 30,
    },
  ],
  NEURO: [
    {
      key: 'migraine',
      dx: ['G43.9'],
      complaint: 'Birtərəfli döyüntülü baş ağrısı, ürəkbulanma, işığa həssaslıq',
      exam: () => 'Nevroloji statusda ocaq əlaməti yoxdur. Meningeal əlamətlər mənfi.',
      plan: 'Tutma zamanı triptan, baş ağrısı gündəliyi, tətikləyicilərdən qaçmaq.',
      vitals: () => ({ sys: 122, dia: 78, hr: 74 }),
      rx: () => [
        ['Sumatriptan', 'TABLET', '50 mg', 'lazım olduqda', 30, 'tutmanın başlanğıcında'],
        ['Ibuprofen', 'TABLET', '400 mg', 'lazım olduqda', 10, 'yeməkdən sonra'],
      ],
      labs: () => ({}),
      followUp: 60,
    },
    {
      key: 'backpain',
      dx: ['M54.5'],
      complaint: 'Bel nahiyəsində ağrı, sol ayağa yayılır',
      exam: (p) => `Bel nahiyəsində əzələ gərginliyi. Laseq əlaməti ${p < 0.5 ? 'solda 45°' : 'mənfi'}.`,
      plan: 'Qısa NSAİD kursu, miorelaksant, fizioterapiya. Ağır qaldırmamaq.',
      vitals: () => ({ sys: 128, dia: 80, hr: 76 }),
      rx: (p) => [
        ['Diclofenac', 'TABLET', '50 mg', 'gündə 2 dəfə', 5, 'yeməkdən sonra'],
        ['Tolperisone', 'TABLET', '150 mg', 'gündə 3 dəfə', 14, null],
        ...(p < 0.5 ? [['Omeprazole', 'CAPSULE', '20 mg', 'gündə 1 dəfə', 7, 'səhər acqarına']] : []),
      ],
      labs: (p) => (p === 0 ? { CRP: { CRP: 7.8 } } : {}),
      followUp: 14,
    },
    {
      key: 'dizziness',
      dx: ['R42'],
      complaint: 'Baş gicəllənməsi, yeriyəndə qeyri-sabitlik',
      exam: () => 'Romberq sınağında yüngül yırğalanma. Nistaqm yoxdur.',
      plan: 'Betahistin, vestibulyar gimnastika. Qəfil vəziyyət dəyişməkdən qaçmaq.',
      vitals: (p) => ({ sys: lerp(138, 126, p), dia: lerp(86, 80, p), hr: 78 }),
      rx: () => [['Betahistine', 'TABLET', '24 mg', 'gündə 2 dəfə', 30, null]],
      labs: (p) => (p === 0 ? { CBC: { WBC: 6.8, RBC: 4.5, HGB: 13.6, HCT: 40, PLT: 256 }, GLU: { GLU: 5.2 } } : {}),
      followUp: 30,
    },
    {
      key: 'tension',
      dx: ['G44.2', 'G47.0'],
      complaint: 'Başı sıxan ağrı, yuxusuzluq, gərginlik',
      exam: () => 'Boyun-ənsə əzələlərində gərginlik. Ocaq əlaməti yoxdur.',
      plan: 'Yuxu gigiyenası, gəzinti, aşağı dozada amitriptilin.',
      vitals: () => ({ sys: 124, dia: 80, hr: 80 }),
      rx: () => [['Amitriptyline', 'TABLET', '25 mg', 'gündə 1 dəfə', 30, 'yatmazdan əvvəl']],
      labs: (p) => (p === 0 ? { TSH: { TSH: 2.6 } } : {}),
      followUp: 45,
    },
    {
      key: 'neuropathy',
      dx: ['G62.9', 'E11.9'],
      complaint: 'Ayaqlarda keyimə, yanğı, gecələr güclənir',
      exam: () => 'Ayaqlarda "corab" tipli həssaslıq azalması. Aşil refleksləri zəif.',
      plan: 'Qabapentin, B qrupu vitaminləri, qan şəkərinə nəzarət.',
      vitals: () => ({ sys: 134, dia: 84, hr: 76 }),
      rx: (p) => [
        ['Gabapentin', 'CAPSULE', '300 mg', 'gündə 3 dəfə', 30, null],
        ...(p < 0.5 ? [['Thiamine + pyridoxine + cyanocobalamin', 'INJECTION', '2 ml', 'gündə 1 dəfə', 10, 'əzələdaxili']] : []),
      ],
      labs: (p) => ({ GLU: { GLU: lerp(8.4, 6.6, p) }, HBA1C: { HBA1C: lerp(8.1, 7.0, p) } }),
      followUp: 60,
    },
  ],
};
// Departments without their own stories borrow the closest one
const storiesOf = (code) => STORIES[code] ?? STORIES.CARD;

// ── data ───────────────────────────────────────────────────────────────────
console.log('Loading doctors, patients and catalogues…');
const doctors = rows(
  'staff_db',
  `SELECT s.user_id AS id, s.first_name || ' ' || s.last_name AS name,
          d.id AS dept_id, d.name AS dept_name, d.code AS dept_code
   FROM staff_members s JOIN departments d ON d.id = s.department_id
   WHERE s.role = 'DOCTOR' AND s.status = 'ACTIVE' ORDER BY s.user_id`,
);
if (doctors.length === 0) throw new Error('No active doctor with a department — invite one first');
const nurses = rows(
  'staff_db',
  `SELECT user_id AS id, first_name || ' ' || last_name AS name FROM staff_members
   WHERE role = 'NURSE' AND status = 'ACTIVE' ORDER BY user_id LIMIT 5`,
);
const patients = rows(
  'patient_db',
  `SELECT id, mrn, first_name || ' ' || last_name AS name, phone, email, gender
   FROM patients WHERE is_active AND last_name NOT LIKE 'Zt%' ORDER BY created_at`,
);
const nsaidAllergic = new Set(
  rows(
    'patient_db',
    `SELECT DISTINCT patient_id AS id FROM patient_allergies
     WHERE category = 'DRUG' AND allergen ~* '(aspirin|ibuprofen|diclofenac|nsaid|нпвс|qsiep)'`,
  ).map((r) => r.id),
);
const meds = new Map(
  rows('record_db', `SELECT id, name, form, default_route AS route FROM medications`).map((m) => [
    `${m.name}|${m.form}`,
    m,
  ]),
);
const NSAIDS = new Set(rows('record_db', `SELECT id FROM medications WHERE 'NSAID' = ANY(allergy_groups)`).map((m) => m.id));
const icd = new Map(rows('record_db', `SELECT code, title_en FROM icd10_codes`).map((c) => [c.code, c.title_en]));
const tests = new Map(rows('record_db', `SELECT code, name FROM lab_test_types`).map((t) => [t.code, t]));
const params = rows(
  'record_db',
  `SELECT test_code, code, name_en, unit, ref_low::float, ref_high::float, decimals, position
   FROM lab_test_parameters ORDER BY position`,
);

// ── clean up the previous run ──────────────────────────────────────────────
const oldIds = rows('appointment_db', `SELECT id FROM appointments WHERE created_by = '${SEED_ID}'`).map((r) => r.id);
if (oldIds.length > 0) {
  const list = oldIds.map(q).join(',');
  psql('record_db', `DELETE FROM encounters WHERE appointment_id IN (${list});`);
  psql('appointment_db', `DELETE FROM appointments WHERE created_by = '${SEED_ID}';`);
  console.log(`Removed ${oldIds.length} visits of the previous run`);
}

// ── build ──────────────────────────────────────────────────────────────────
const chosen = patients.filter((p) => hash01(`seed-records|${p.id}`) < PATIENT_SHARE);
const appointments = [];
const visits = [];
for (const patient of chosen) {
  const doctor = pick(`${patient.id}|doctor`, doctors);
  const story = pick(`${patient.id}|story`, storiesOf(doctor.dept_code));
  const count = 1 + Math.floor(hash01(`${patient.id}|count`) * 4); // 1–4
  // the latest visit 7–45 days ago, earlier ones 50–110 days apart
  let daysAgo = Math.round(between(`${patient.id}|last`, 7, 45));
  const ages = [];
  for (let i = 0; i < count; i++) {
    ages.unshift(daysAgo);
    daysAgo += Math.round(between(`${patient.id}|gap${i}`, 50, 110));
  }
  const height = Math.round(patient.gender === 'MALE' ? between(`${patient.id}|h`, 168, 186) : between(`${patient.id}|h`, 155, 172));
  const weight = round(patient.gender === 'MALE' ? between(`${patient.id}|w`, 72, 98) : between(`${patient.id}|w`, 56, 84), 1);

  ages.filter((a) => a <= 365).forEach((age, index, list) => {
    const p = list.length === 1 ? 0 : index / (list.length - 1);
    const key = `${patient.id}|${index}`;
    const startsAt = visitTime(key, age);
    const appointmentId = randomUUID();
    const encounterId = randomUUID();
    appointments.push({ id: appointmentId, encounterId, patient, doctor, startsAt, type: index === 0 ? 'CONSULTATION' : 'FOLLOW_UP' });
    visits.push({ id: encounterId, appointmentId, patient, doctor, story, p, key, startsAt, height, weight, type: index === 0 ? 'CONSULTATION' : 'FOLLOW_UP' });
  });
}

// ── appointments (skipped when the doctor or patient is busy then) ────────
const apptSql = appointments
  .map(
    (a) => `INSERT INTO appointments (id, patient_id, doctor_id, department_id, patient_name, patient_mrn,
      patient_phone, patient_email, doctor_name, department_name, department_code, starts_at, ends_at,
      type, status, reason, encounter_id, checked_in_at, started_at, completed_at, created_by, created_at, updated_at)
    VALUES (${q(a.id)}, ${q(a.patient.id)}, ${q(a.doctor.id)}, ${q(a.doctor.dept_id)}, ${q(a.patient.name)},
      ${q(a.patient.mrn)}, ${q(a.patient.phone)}, ${q(a.patient.email)}, ${q(a.doctor.name)}, ${q(a.doctor.dept_name)},
      ${q(a.doctor.dept_code)}, ${q(a.startsAt.toISOString())}, ${q(new Date(+a.startsAt + 20 * MIN).toISOString())},
      ${q(a.type)}, 'COMPLETED', NULL, ${q(a.encounterId)}, ${q(new Date(+a.startsAt - 10 * MIN).toISOString())},
      ${q(new Date(+a.startsAt + 2 * MIN).toISOString())}, ${q(new Date(+a.startsAt + 22 * MIN).toISOString())},
      '${SEED_ID}', ${q(new Date(+a.startsAt - 7 * DAY).toISOString())}, ${q(new Date(+a.startsAt + 22 * MIN).toISOString())})
    ON CONFLICT DO NOTHING;`,
  )
  .join('\n');
psql('appointment_db', `BEGIN;\n${apptSql}\nCOMMIT;`);
const made = new Set(rows('appointment_db', `SELECT id FROM appointments WHERE created_by = '${SEED_ID}'`).map((r) => r.id));

// ── visits ─────────────────────────────────────────────────────────────────
const sql = [];
let counts = { visits: 0, vitals: 0, diagnoses: 0, prescriptions: 0, labs: 0 };
for (const v of visits) {
  if (!made.has(v.appointmentId)) continue;
  const { story, p, key, doctor, patient } = v;
  const started = v.startsAt.getTime() + 2 * MIN;
  const closed = started + 20 * MIN;
  const at = (ms) => q(new Date(ms).toISOString());
  sql.push(`INSERT INTO encounters (id, appointment_id, patient_id, doctor_id, department_id, patient_name,
      patient_mrn, patient_email, doctor_name, department_name, department_code, appointment_type, status,
      chief_complaint, examination_notes, treatment_plan, follow_up_in_days, started_at, closed_at, created_at, updated_at)
    VALUES (${q(v.id)}, ${q(v.appointmentId)}, ${q(patient.id)}, ${q(doctor.id)}, ${q(doctor.dept_id)},
      ${q(patient.name)}, ${q(patient.mrn)}, ${q(patient.email)}, ${q(doctor.name)}, ${q(doctor.dept_name)},
      ${q(doctor.dept_code)}, ${q(v.type)}, 'CLOSED', ${q(p === 0 ? story.complaint : `Təkrar müayinə: ${story.complaint.toLowerCase()}`)},
      ${q(story.exam(p))}, ${q(story.plan)}, ${story.followUp}, ${at(started)}, ${at(closed)}, ${at(started)}, ${at(closed)});`);
  counts.visits++;

  // vitals: the story's values with a little noise
  const vt = story.vitals(p);
  const noise = (name, spread) => (hash01(`${key}|${name}`) - 0.5) * spread;
  sql.push(`INSERT INTO vital_signs (encounter_id, patient_id, temperature_c, systolic_bp, diastolic_bp,
      heart_rate, respiratory_rate, oxygen_saturation, weight_kg, height_cm, recorded_by, recorded_by_name, recorded_at)
    VALUES (${q(v.id)}, ${q(patient.id)}, ${round(36.6 + noise('t', 0.6), 1)}, ${Math.round(vt.sys + noise('s', 8))},
      ${Math.round(vt.dia + noise('d', 6))}, ${Math.round(vt.hr + noise('h', 6))}, ${Math.round(16 + noise('r', 4))},
      ${Math.round(97 + noise('o', 3))}, ${round(v.weight + (vt.weightDelta ?? 0) + noise('w', 1.2), 1)}, ${v.height},
      ${q(doctor.id)}, ${q(doctor.name)}, ${at(started + 4 * MIN)});`);
  counts.vitals++;

  story.dx.forEach((code, i) => {
    sql.push(`INSERT INTO diagnoses (encounter_id, patient_id, icd10_code, description, type, created_at)
      VALUES (${q(v.id)}, ${q(patient.id)}, ${q(code)}, ${q((icd.get(code) ?? code).slice(0, 255))},
        '${i === 0 ? 'PRIMARY' : 'SECONDARY'}', ${at(started + (8 + i) * MIN)});`);
    counts.diagnoses++;
  });

  const lines = story
    .rx(p)
    .map(([name, form, dosage, frequency, days, instructions]) => ({ med: meds.get(`${name}|${form}`), dosage, frequency, days, instructions }))
    .filter((l) => l.med && !(nsaidAllergic.has(patient.id) && NSAIDS.has(l.med.id)));
  if (lines.length > 0) {
    const rxId = randomUUID();
    sql.push(`INSERT INTO prescriptions (id, encounter_id, patient_id, doctor_id, doctor_name, status, created_at, updated_at)
      VALUES (${q(rxId)}, ${q(v.id)}, ${q(patient.id)}, ${q(doctor.id)}, ${q(doctor.name)}, 'ACTIVE', ${at(started + 15 * MIN)}, ${at(started + 15 * MIN)});`);
    lines.forEach((l, position) => {
      sql.push(`INSERT INTO prescription_items (prescription_id, medication_id, medication_name, form, dosage,
          frequency, route, duration_days, instructions, position)
        VALUES (${q(rxId)}, ${q(l.med.id)}, ${q(l.med.name)}, ${q(l.med.form)}, ${q(l.dosage)}, ${q(l.frequency)},
          ${q(l.med.route)}, ${l.days}, ${q(l.instructions)}, ${position});`);
    });
    counts.prescriptions++;
  }

  // lab orders, all completed: given values for the story's parameters,
  // a normal value for the rest of a panel; flags against the ranges
  for (const [code, given] of Object.entries(story.labs(p))) {
    const test = tests.get(code);
    if (!test) continue;
    const orderId = randomUUID();
    const nurse = nurses.length ? pick(`${key}|${code}|nurse`, nurses) : { id: doctor.id, name: doctor.name };
    const values = params
      .filter((x) => x.test_code === code)
      .map((x) => {
        const target =
          given[x.code] ??
          (x.ref_low !== null && x.ref_high !== null
            ? lerp(x.ref_low, x.ref_high, 0.35 + hash01(`${key}|${x.code}`) * 0.3)
            : (x.ref_high ?? x.ref_low ?? 1) * 0.8);
        const value = round(target * (1 + (hash01(`${key}|${x.code}|n`) - 0.5) * 0.04), x.decimals);
        const flag = x.ref_low !== null && value < x.ref_low ? 'LOW' : x.ref_high !== null && value > x.ref_high ? 'HIGH' : null;
        return { ...x, value, flag };
      });
    const abnormal = values.some((x) => x.flag);
    const collected = started + 30 * MIN;
    const completed = collected + Math.round(between(`${key}|${code}|tat`, 2, 26)) * 60 * MIN;
    sql.push(`INSERT INTO lab_orders (id, encounter_id, patient_id, patient_name, patient_mrn, department_id,
        ordered_by, ordered_by_name, test_code, test_name, priority, status, sample_collected_at, sample_collected_by,
        sample_collected_by_name, result_value, result_summary, is_abnormal, completed_at, completed_by, completed_by_name,
        created_at, updated_at)
      VALUES (${q(orderId)}, ${q(v.id)}, ${q(patient.id)}, ${q(patient.name)}, ${q(patient.mrn)}, ${q(doctor.dept_id)},
        ${q(doctor.id)}, ${q(doctor.name)}, ${q(code)}, ${q(test.name)}, 'ROUTINE', 'COMPLETED', ${at(collected)},
        ${q(nurse.id)}, ${q(nurse.name)}, ${values.length === 1 ? q(values[0].value.toFixed(values[0].decimals)) : 'NULL'},
        NULL, ${abnormal}, ${at(completed)}, ${q(nurse.id)}, ${q(nurse.name)}, ${at(started + 12 * MIN)}, ${at(completed)});`);
    values.forEach((x, position) => {
      sql.push(`INSERT INTO lab_result_values (lab_order_id, parameter_code, name_en, value, unit, ref_low, ref_high, flag, position)
        VALUES (${q(orderId)}, ${q(x.code)}, ${q(x.name_en)}, ${x.value}, ${q(x.unit)}, ${q(x.ref_low)}, ${q(x.ref_high)}, ${q(x.flag)}, ${position});`);
    });
    counts.labs++;
  }
}
psql('record_db', `BEGIN;\n${sql.join('\n')}\nCOMMIT;`);

const skipped = appointments.length - made.size;
console.log(
  `Done: ${chosen.length} patients, ${counts.visits} visits, ${counts.vitals} vital sets, ` +
    `${counts.diagnoses} diagnoses, ${counts.prescriptions} prescriptions, ${counts.labs} lab orders` +
    (skipped ? ` (${skipped} visits skipped: the doctor or patient was busy then)` : ''),
);
