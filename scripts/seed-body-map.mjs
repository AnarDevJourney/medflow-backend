// Demo body-map marks (3D phase) for visits whose primary diagnosis has a
// place on the body: back pain, headaches, neuropathy, shoulder, ankle,
// gout, knee osteoarthritis. A patient keeps the same side in every visit,
// so repeated visits show up as "recurring" places. Written straight into
// record_db (closed visits can't be changed over the API). Re-runnable:
// the marks of those visits are replaced.
// Usage (Docker stack running, history seeded): node scripts/seed-body-map.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const psql = (db, sql) =>
  execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'medflow', '-d', db, '-tAq', '-v', 'ON_ERROR_STOP=1'],
    { encoding: 'utf8', input: sql, maxBuffer: 64 * 1024 * 1024 },
  ).trim();
const rows = (db, sql) => JSON.parse(psql(db, `SELECT coalesce(json_agg(t), '[]') FROM (${sql}) t;`) || '[]');
const q = (v) =>
  v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const hash01 = (key) => parseInt(createHash('sha1').update(key).digest('hex').slice(0, 8), 16) / 2 ** 32;
const pick = (key, list) => list[Math.floor(hash01(key) * list.length)];
const between = (key, lo, hi) => lo + Math.floor(hash01(key) * (hi - lo + 1));

// code → marks; side 'P' = the patient's side (stable), 'B' = both sides
const PLANS = {
  'M54.5': [{ region: 'LOWER_BACK', side: 'MIDLINE', surface: 'POSTERIOR', type: 'PAIN', pain: [4, 8],
    notes: ['Əyiləndə artır', 'Səhərlər qıcolma', 'Uzun oturduqdan sonra güclənir', null] }],
  'G43.9': [{ region: 'HEAD', side: 'P', surface: 'ANTERIOR', type: 'PAIN', pain: [6, 9],
    notes: ['Pulsasiyaedici, işığa həssaslıq', 'Ürəkbulanma ilə', 'Tutmalar ayda 3–4 dəfə', null] }],
  'G44.2': [
    { region: 'HEAD', side: 'MIDLINE', surface: 'POSTERIOR', type: 'PAIN', pain: [3, 5],
      notes: ['Sıxıcı, ənsə nahiyəsində', 'Axşamlar güclənir', null] },
    { region: 'NECK', side: 'MIDLINE', surface: 'POSTERIOR', type: 'PAIN', pain: [2, 4], chance: 0.5,
      notes: ['Boyun əzələlərində gərginlik', null] },
  ],
  'G62.9': [{ region: 'FOOT', side: 'B', surface: 'ANTERIOR', type: 'NUMBNESS', severity: ['MILD', 'MODERATE'],
    notes: ['Corab tipli keyimə', 'Gecələr göynəmə', null] }],
  'M75.1': [{ region: 'SHOULDER', side: 'P', surface: 'ANTERIOR', type: 'PAIN', pain: [4, 7],
    notes: ['Qolu yuxarı qaldıranda ağrı', 'Gecə o tərəfə uzananda artır', null] }],
  'S93.4': [
    { region: 'ANKLE', side: 'P', surface: 'ANTERIOR', type: 'SWELLING', severity: ['MODERATE', 'SEVERE'],
      notes: ['Xarici topuq ətrafında ödem', 'Basanda ağrı', null] },
    { region: 'ANKLE', side: 'P', surface: 'POSTERIOR', type: 'BRUISE', severity: ['MILD', 'MODERATE'], chance: 0.6,
      notes: ['Göyərmə 2 gündür', null] },
  ],
  'M10.9': [
    { region: 'FOOT', side: 'P', surface: 'ANTERIOR', type: 'PAIN', pain: [7, 9],
      notes: ['Baş barmaqda kəskin ağrı', 'Gecə başlayıb', null] },
    { region: 'FOOT', side: 'P', surface: 'ANTERIOR', type: 'SWELLING', severity: ['MODERATE'], chance: 0.7,
      notes: ['Qızartı və şişkinlik', null] },
  ],
  'M17.9': [
    { region: 'KNEE', side: 'P', surface: 'ANTERIOR', type: 'PAIN', pain: [4, 7],
      notes: ['Pilləkəndə artır', 'Səhər sərtliyi 15 dəq', 'Uzun yeriyəndə ağrı', null] },
    { region: 'KNEE', side: 'P', surface: 'ANTERIOR', type: 'SWELLING', severity: ['MILD'], chance: 0.4,
      notes: [null] },
  ],
};

const severityFor = (score) => (score >= 7 ? 'SEVERE' : score >= 4 ? 'MODERATE' : 'MILD');

const visits = rows(
  'record_db',
  `SELECT e.id, e.patient_id, e.doctor_id, e.started_at, d.icd10_code AS code
     FROM encounters e
     JOIN diagnoses d ON d.encounter_id = e.id AND d.type = 'PRIMARY'
    WHERE d.icd10_code IN (${Object.keys(PLANS).map(q).join(', ')})`,
);

const sql = [];
let marks = 0;
for (const v of visits) {
  sql.push(`DELETE FROM body_findings WHERE encounter_id = ${q(v.id)};`);
  PLANS[v.code].forEach((plan, i) => {
    const key = `${v.id}:${i}`;
    if (plan.chance !== undefined && hash01(`${key}:chance`) > plan.chance) return;
    const own = hash01(`${v.patient_id}:${v.code}:side`) < 0.5 ? 'LEFT' : 'RIGHT';
    const sides = plan.side === 'B' ? ['LEFT', 'RIGHT'] : [plan.side === 'P' ? own : plan.side];
    const score = plan.pain ? between(`${key}:pain`, plan.pain[0], plan.pain[1]) : null;
    const severity = plan.pain ? severityFor(score) : pick(`${key}:sev`, plan.severity);
    const note = pick(`${key}:note`, plan.notes);
    sides.forEach((side, k) => {
      const at = `(${q(v.started_at)}::timestamptz + interval '${4 + i * 2 + k} minutes')`;
      sql.push(
        `INSERT INTO body_findings (encounter_id, patient_id, region, side, surface, finding_type, severity, pain_score, note, created_by, created_at, updated_at)
         VALUES (${q(v.id)}, ${q(v.patient_id)}, ${q(plan.region)}, ${q(side)}, ${q(plan.surface)}, ${q(plan.type)}, ${q(severity)}, ${q(score)}, ${q(note)}, ${q(v.doctor_id)}, ${at}, ${at});`,
      );
      marks += 1;
    });
  });
}
psql('record_db', `BEGIN;\n${sql.join('\n')}\nCOMMIT;`);
console.log(`body map: ${marks} marks in ${visits.length} visits`);
