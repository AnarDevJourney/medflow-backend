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
const PATIENT_SHARE = 0.5;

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

  GEN: [
    {
      key: 'uri',
      dx: ['J06.9'],
      complaint: 'Boğaz ağrısı, burun axması, hərarət 37,8 °C, halsızlıq',
      exam: () => 'Udlaq hiperemiyalıdır. Ağciyərlərdə vezikulyar tənəffüs, xırıltı yoxdur.',
      plan: 'Bol maye, yataq rejimi, simptomatik müalicə. 5 gündən sonra yaxşılaşma olmasa təkrar müraciət.',
      vitals: () => ({ sys: 118, dia: 76, hr: 88, temp: 37.8 }),
      rx: () => [
        ['Paracetamol', 'TABLET', '500 mg', 'gündə 3 dəfə', 5, 'hərarət 38 °C-dən yuxarı olduqda'],
        ['Xylometazoline', 'NASAL_SPRAY', '0.1%', 'gündə 3 dəfə', 5, 'hər burun dəliyinə 1 püskürtmə'],
      ],
      labs: (p) => (p === 0 ? { CBC: { WBC: 9.8, RBC: 4.6, HGB: 13.9, HCT: 41, PLT: 262 }, CRP: { CRP: 12.4 } } : {}),
      followUp: 7,
    },
    {
      key: 'gen-hypertension',
      dx: ['I10'],
      complaint: 'Səhərlər baş ağrısı, təzyiq 160/100-ə qədər qalxır',
      exam: (p) => `Ürək tonları ritmik, II ton aortada aksentli. AT ${p < 0.5 ? 'yüksək' : 'hədəf səviyyədə'}.`,
      plan: 'Duzsuz pəhriz, çəkinin azaldılması, gündəlik təzyiq gündəliyi.',
      vitals: (p) => ({ sys: lerp(158, 128, p), dia: lerp(98, 80, p), hr: lerp(82, 72, p) }),
      rx: (p) => [
        ['Losartan', 'TABLET', '50 mg', 'gündə 1 dəfə', 30, 'səhər'],
        ...(p > 0.3 ? [['Indapamide', 'TABLET', '1.5 mg', 'gündə 1 dəfə', 30, 'səhər']] : []),
      ],
      labs: (p) => (p === 0 ? { CREA: { CREA: 84 }, GLU: { GLU: 5.4 }, LIPID: { TCHOL: 5.8, LDL: 3.6, HDL: 1.3, TG: 1.6 } } : {}),
      followUp: 30,
    },
    {
      key: 'gastritis',
      dx: ['K29.5'],
      complaint: 'Epiqastral nahiyədə ağrı, ürəkyanma, yeməkdən sonra ağırlıq',
      exam: () => 'Dil ağ ərplə örtülüb. Epiqastriyada palpasiyada ağrı. Qaraciyər böyüməyib.',
      plan: 'Pəhriz (acılı, qızardılmış qidalar istisna), proton pompası inhibitoru. Lazım olsa FQDS.',
      vitals: () => ({ sys: 122, dia: 78, hr: 76 }),
      rx: (p) => [
        ['Omeprazole', 'CAPSULE', '20 mg', 'gündə 2 dəfə', p < 0.5 ? 14 : 28, 'yeməkdən 30 dəqiqə əvvəl'],
        ...(p < 0.5 ? [['Domperidone', 'TABLET', '10 mg', 'gündə 3 dəfə', 7, 'yeməkdən əvvəl']] : []),
      ],
      labs: (p) => (p === 0 ? { CBC: { WBC: 6.2, RBC: 4.5, HGB: 13.1, HCT: 39, PLT: 248 }, ALT: { ALT: 28 } } : {}),
      followUp: 30,
    },
    {
      key: 'hypothyroid',
      dx: ['E03.9'],
      complaint: 'Yorğunluq, üşümə, çəki artımı, dərinin quruluğu',
      exam: () => 'Dəri quru. Qalxanabənzər vəzi palpasiyada ağrısız, yüngül böyümüş.',
      plan: 'Levotiroksin, 6–8 həftədən sonra TSH nəzarəti.',
      vitals: (p) => ({ sys: 124, dia: 80, hr: lerp(58, 68, p), weightDelta: lerp(0, -2, p) }),
      rx: (p) => [['Levothyroxine', 'TABLET', p < 0.5 ? '50 mcg' : '75 mcg', 'gündə 1 dəfə', 60, 'səhər acqarına']],
      labs: (p) => ({ TSH: { TSH: lerp(9.6, 2.3, p) } }),
      followUp: 60,
    },
    {
      key: 'uti',
      dx: ['N39.0'],
      complaint: 'Sidik ifrazı zamanı göynəmə, tez-tez sidiyə getmə',
      exam: () => 'Qarın yumşaq, qasıqüstü nahiyədə yüngül ağrı. Pasternatski əlaməti mənfi.',
      plan: 'Bol maye, antibakterial müalicə. Kurs bitdikdən sonra sidik analizi.',
      vitals: () => ({ sys: 116, dia: 74, hr: 82, temp: 37.3 }),
      rx: () => [['Nitrofurantoin', 'TABLET', '100 mg', 'gündə 2 dəfə', 7, 'yeməklə']],
      labs: (p) => (p === 0 ? { CBC: { WBC: 10.6, RBC: 4.4, HGB: 12.8, HCT: 38, PLT: 270 }, CRP: { CRP: 9.1 } } : {}),
      followUp: 14,
    },
  ],
  PED: [
    {
      key: 'ped-uri',
      dx: ['J06.9'],
      complaint: 'Hərarət 38,2 °C, burun axması, öskürək, iştahsızlıq',
      exam: () => 'Udlaq hiperemiyalıdır. Ağciyərlərdə sərt tənəffüs, xırıltı yoxdur.',
      plan: 'Bol maye, hərarət salıcı, burun yuyulması. 3 gündən sonra hərarət düşməsə müraciət.',
      vitals: () => ({ sys: 98, dia: 62, temp: 38.2 }),
      rx: () => [
        ['Paracetamol', 'SUSPENSION', '120 mg/5 ml', 'gündə 3 dəfə', 5, 'hərarət 38 °C-dən yuxarı olduqda'],
        ['Sodium chloride', 'SOLUTION', '0.9%', 'gündə 4 dəfə', 7, 'burun yuyulması'],
      ],
      labs: (p) => (p === 0 ? { CBC: { WBC: 11.2, RBC: 4.5, HGB: 12.4, HCT: 37, PLT: 310 } } : {}),
      followUp: 7,
    },
    {
      key: 'tonsillitis',
      dx: ['J03.9'],
      complaint: 'Boğaz ağrısı, udqunmada çətinlik, hərarət 38,6 °C',
      exam: () => 'Badamcıqlar böyümüş, ərplidir. Çənəaltı limfa düyünləri böyümüş və ağrılıdır.',
      plan: 'Antibiotik kursu 10 gün, hərarət salıcı, yumşaq qida.',
      vitals: () => ({ sys: 100, dia: 64, temp: 38.6 }),
      rx: () => [
        ['Amoxicillin', 'CAPSULE', '250 mg', 'gündə 3 dəfə', 10, null],
        ['Ibuprofen', 'SUSPENSION', '100 mg/5 ml', 'gündə 3 dəfə', 5, 'yeməkdən sonra'],
      ],
      labs: (p) => (p === 0 ? { CBC: { WBC: 14.1, RBC: 4.6, HGB: 12.6, HCT: 38, PLT: 335 }, CRP: { CRP: 32 } } : {}),
      followUp: 10,
    },
    {
      key: 'bronchitis',
      dx: ['J20.9'],
      complaint: 'Nəmli öskürək, gecələr güclənir, yüngül təngnəfəslik',
      exam: () => 'Ağciyərlərdə səpələnmiş quru və nəm xırıltılar.',
      plan: 'Bəlğəmgətirici, nebulayzer, otağın nəmləndirilməsi.',
      vitals: () => ({ sys: 100, dia: 62, temp: 37.4 }),
      rx: () => [
        ['Ambroxol', 'SYRUP', '15 mg/5 ml', 'gündə 3 dəfə', 7, null],
        ['Budesonide', 'NEBULIZER', '0.25 mg', 'gündə 2 dəfə', 5, 'nebulayzer vasitəsilə'],
      ],
      labs: () => ({}),
      followUp: 7,
    },
    {
      key: 'ped-anemia',
      dx: ['D50.9'],
      complaint: 'Solğunluq, tez yorulma, iştahsızlıq',
      exam: () => 'Dəri və selikli qişalar solğun. Daxili orqanlarda patologiya yoxdur.',
      plan: 'Dəmir preparatı, qidalanmanın düzəldilməsi. 1 aydan sonra qan analizi.',
      vitals: () => ({ sys: 96, dia: 60 }),
      rx: () => [['Iron(III) hydroxide polymaltose', 'TABLET', '50 mg', 'gündə 1 dəfə', 60, 'yeməklə']],
      labs: (p) => ({ CBC: { WBC: 7.2, RBC: lerp(3.8, 4.4, p), HGB: lerp(9.4, 12.0, p), HCT: lerp(29, 36, p), PLT: 320 } }),
      followUp: 30,
    },
    {
      key: 'gastroenteritis',
      dx: ['A09'],
      complaint: 'Qusma, sulu ishal gündə 5–6 dəfə, qarın ağrısı',
      exam: () => 'Dil quru. Qarın yumşaq, göbək ətrafında ağrılı. Yüngül susuzlaşma əlamətləri.',
      plan: 'Oral rehidratasiya, probiotik, pəhriz. Susuzlaşma artarsa təcili müraciət.',
      vitals: () => ({ sys: 94, dia: 58, temp: 37.6 }),
      rx: () => [
        ['Oral rehydration salts', 'POWDER', '1 paket / 200 ml', 'hər ishaldan sonra', 3, null],
        ['Diosmectite', 'POWDER', '3 g', 'gündə 2 dəfə', 3, null],
        ['Saccharomyces boulardii', 'CAPSULE', '250 mg', 'gündə 2 dəfə', 7, null],
      ],
      labs: () => ({}),
      followUp: 5,
    },
    {
      key: 'checkup',
      dx: ['Z00.1', 'E55.9'],
      complaint: 'Profilaktik müayinə, valideynlər yuxunun narahat olmasından şikayət edir',
      exam: () => 'Fiziki inkişaf yaşa uyğundur. Daxili orqanlarda patologiya aşkar edilmədi.',
      plan: 'D vitamini profilaktikası, gündəlik gəzinti, növbəti profilaktik müayinə 6 aydan sonra.',
      vitals: () => ({ sys: 98, dia: 60 }),
      rx: () => [['Colecalciferol', 'DROPS', '1000 BV', 'gündə 1 dəfə', 90, 'səhər']],
      labs: (p) => (p === 0 ? { CBC: { WBC: 7.0, RBC: 4.6, HGB: 12.9, HCT: 38, PLT: 290 } } : {}),
      followUp: 180,
    },
  ],
  ORTH: [
    {
      key: 'knee',
      dx: ['M17.9'],
      complaint: 'Diz oynağında ağrı, pilləkən enərkən güclənir, səhər qısa müddətli tutqunluq',
      exam: (p) => `Sağ diz oynağı konfiqurasiyası dəyişməyib, hərəkətdə krepitasiya. Ağrı ${p < 0.5 ? 'orta' : 'yüngül'}.`,
      plan: 'Çəkinin azaldılması, müalicəvi gimnastika, qısa NSAİD kursu. Rentgen müayinəsi.',
      vitals: () => ({ sys: 134, dia: 84, hr: 74 }),
      rx: () => [
        ['Meloxicam', 'TABLET', '15 mg', 'gündə 1 dəfə', 14, 'yeməkdən sonra'],
        ['Diclofenac', 'GEL', '1%', 'gündə 3 dəfə', 14, 'oynağa sürtmək'],
      ],
      labs: (p) => (p === 0 ? { CRP: { CRP: 4.2 } } : {}),
      followUp: 30,
    },
    {
      key: 'ankle',
      dx: ['S93.4'],
      complaint: 'İdman zamanı ayaq biləyini burxub, şişkinlik və ağrı',
      exam: (p) => `Sol ayaq biləyində ${p < 0.5 ? 'ödem və hematoma' : 'yüngül qalıq ödem'}, palpasiyada ağrı. Sınıq əlaməti yoxdur.`,
      plan: 'Elastik sarğı, soyuq kompress, ayağın hündürdə saxlanması, 2 həftə yüklənməmək.',
      vitals: () => ({ sys: 122, dia: 76, hr: 78 }),
      rx: () => [
        ['Ibuprofen', 'TABLET', '400 mg', 'gündə 3 dəfə', 5, 'yeməkdən sonra'],
        ['Diclofenac', 'GEL', '1%', 'gündə 3 dəfə', 10, null],
      ],
      labs: () => ({}),
      followUp: 14,
    },
    {
      key: 'shoulder',
      dx: ['M75.1'],
      complaint: 'Çiyində ağrı, qolu yuxarı qaldıranda güclənir, gecələr narahat edir',
      exam: () => 'Sağ çiyin oynağında aktiv hərəkətlər məhdud və ağrılı. Passiv hərəkətlər qorunub.',
      plan: 'NSAİD, miorelaksant, fizioterapiya kursu. USM müayinəsi.',
      vitals: () => ({ sys: 128, dia: 82, hr: 72 }),
      rx: () => [
        ['Meloxicam', 'TABLET', '7.5 mg', 'gündə 1 dəfə', 10, 'yeməkdən sonra'],
        ['Tolperisone', 'TABLET', '150 mg', 'gündə 3 dəfə', 14, null],
      ],
      labs: () => ({}),
      followUp: 21,
    },
    {
      key: 'gout',
      dx: ['M10.9'],
      complaint: 'Baş barmağın oynağında kəskin ağrı, qızartı və şişkinlik',
      exam: () => 'I metatarzofalanqeal oynaq ödemli, hiperemiyalı, toxunanda kəskin ağrılı.',
      plan: 'Kəskin dövrdə kolxisin, sonra allopurinol. Ət və spirtli içkilərin məhdudlaşdırılması.',
      vitals: () => ({ sys: 142, dia: 88, hr: 80 }),
      rx: (p) => (p === 0 ? [['Colchicine', 'TABLET', '0.5 mg', 'gündə 2 dəfə', 7, null]] : [['Allopurinol', 'TABLET', '100 mg', 'gündə 1 dəfə', 30, 'yeməkdən sonra']]),
      labs: (p) => ({ CREA: { CREA: lerp(104, 92, p) }, CRP: { CRP: lerp(18, 3, p) } }),
      followUp: 30,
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
  `SELECT user_id AS id, first_name || ' ' || last_name AS name, department_id AS dept_id FROM staff_members
   WHERE role = 'NURSE' AND status = 'ACTIVE' ORDER BY user_id`,
);
const patients = rows(
  'patient_db',
  `SELECT id, mrn, first_name || ' ' || last_name AS name, phone, email, gender,
          extract(year from age(date_of_birth))::int AS age
   FROM patients WHERE is_active AND last_name NOT LIKE 'Zt%' ORDER BY created_at`,
);
// A patient's drug allergies as medication allergy groups (nothing they
// react to is ever prescribed)
const ALLERGY_GROUPS = [
  [/penis|penic|amoks|amox|ampis/i, 'PENICILLIN'],
  [/aspirin|ibupro|diklo|diclo|qsiep|nsaid/i, 'NSAID'],
  [/sulfa/i, 'SULFONAMIDE'],
];
const allergyGroups = new Map();
for (const r of rows('patient_db', `SELECT patient_id AS id, allergen FROM patient_allergies WHERE category = 'DRUG'`)) {
  for (const [re, group] of ALLERGY_GROUPS) {
    if (!re.test(r.allergen)) continue;
    if (!allergyGroups.has(r.id)) allergyGroups.set(r.id, new Set());
    allergyGroups.get(r.id).add(group);
  }
}
const reactsTo = (patientId, med) => (med.groups ?? []).some((g) => allergyGroups.get(patientId)?.has(g));
const meds = new Map(
  rows('record_db', `SELECT id, name, form, default_route AS route, allergy_groups AS groups FROM medications`).map((m) => [
    `${m.name}|${m.form}`,
    m,
  ]),
);
const icd = new Map(rows('record_db', `SELECT code, title_en FROM icd10_codes`).map((c) => [c.code, c.title_en]));
const tests = new Map(rows('record_db', `SELECT code, name FROM lab_test_types`).map((t) => [t.code, t]));
const params = rows(
  'record_db',
  `SELECT test_code, code, name_en, unit, ref_low::float, ref_high::float, decimals, position
   FROM lab_test_parameters ORDER BY position`,
);

// Children see the pediatricians, adults the other doctors
const pediatricians = doctors.filter((d) => d.dept_code === 'PED');
const adultDoctors = doctors.filter((d) => d.dept_code !== 'PED');
const doctorsFor = (patient) =>
  (patient.age < 18 ? pediatricians : adultDoctors).length ? (patient.age < 18 ? pediatricians : adultDoctors) : doctors;
// Height / weight that fit the age
function bodyOf(patient) {
  const a = patient.age;
  if (a < 18) {
    const height = Math.round(a < 1 ? 70 : Math.min(178, 76 + a * 6 + between(`${patient.id}|h`, -4, 4)));
    const weight = round(a < 1 ? 8.5 : Math.max(9, 2 * a + 8 + between(`${patient.id}|w`, -2, 4) + (a > 12 ? (a - 12) * 2.5 : 0)), 1);
    return { height, weight };
  }
  const male = patient.gender === 'MALE';
  return {
    height: Math.round(male ? between(`${patient.id}|h`, 168, 186) : between(`${patient.id}|h`, 155, 172)),
    weight: round(male ? between(`${patient.id}|w`, 72, 98) : between(`${patient.id}|w`, 56, 84), 1),
  };
}
const nurseOf = (key, deptId) => {
  const own = nurses.filter((n) => n.dept_id === deptId);
  return own.length ? pick(key, own) : nurses.length ? pick(key, nurses) : null;
};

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
const historyOf = new Map(); // patient → the story of their history visits
for (const patient of chosen) {
  const doctor = pick(`${patient.id}|doctor`, doctorsFor(patient));
  const story = pick(`${patient.id}|story`, storiesOf(doctor.dept_code));
  const count = 1 + Math.floor(hash01(`${patient.id}|count`) * 4); // 1–4
  // the latest visit 7–45 days ago, earlier ones 50–110 days apart
  let daysAgo = Math.round(between(`${patient.id}|last`, 7, 45));
  const ages = [];
  for (let i = 0; i < count; i++) {
    ages.unshift(daysAgo);
    daysAgo += Math.round(between(`${patient.id}|gap${i}`, 50, 110));
  }
  const { height, weight } = bodyOf(patient);

  ages.filter((a) => a <= 365).forEach((age, index, list) => {
    const p = list.length === 1 ? 0 : index / (list.length - 1);
    const key = `${patient.id}|${index}`;
    const startsAt = visitTime(key, age);
    const appointmentId = randomUUID();
    const encounterId = randomUUID();
    appointments.push({ id: appointmentId, encounterId, patient, doctor, startsAt, type: index === 0 ? 'CONSULTATION' : 'FOLLOW_UP' });
    visits.push({ id: encounterId, appointmentId, patient, doctor, story, p, key, startsAt, height, weight, type: index === 0 ? 'CONSULTATION' : 'FOLLOW_UP' });
    historyOf.set(patient.id, { story, dept: doctor.dept_code });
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

// ── visits for the appointments already marked COMPLETED ──────────────────
// (seed-appointments writes the last two weeks without visits). Same story
// as the patient's history when it is the same department.
const finished = rows(
  'appointment_db',
  `SELECT id, patient_id, doctor_id, type, starts_at FROM appointments
   WHERE status = 'COMPLETED' AND encounter_id IS NULL ORDER BY starts_at`,
);
const patientById = new Map(patients.map((x) => [x.id, x]));
const doctorById = new Map(doctors.map((x) => [x.id, x]));
const historySkipped = appointments.length - made.size;
const attached = [];
for (const a of finished) {
  const patient = patientById.get(a.patient_id);
  const doctor = doctorById.get(a.doctor_id);
  if (!patient || !doctor) continue;
  const past = historyOf.get(patient.id);
  const story = past && past.dept === doctor.dept_code ? past.story : pick(`${patient.id}|${doctor.dept_code}|story`, storiesOf(doctor.dept_code));
  const id = randomUUID();
  visits.push({
    id, appointmentId: a.id, patient, doctor, story, p: past?.story === story ? 1 : 0, key: `${a.id}|visit`,
    startsAt: new Date(a.starts_at), ...bodyOf(patient), type: a.type,
  });
  historyOf.set(patient.id, { story, dept: doctor.dept_code });
  made.add(a.id);
  attached.push([a.id, id]);
}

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
  const hr = vt.hr ?? (patient.age < 18 ? Math.max(75, 120 - patient.age * 3) : 76);
  const vitalsBy = hash01(`${key}|vby`) < 0.7 ? nurseOf(`${key}|vn`, doctor.dept_id) ?? doctor : doctor;
  sql.push(`INSERT INTO vital_signs (encounter_id, patient_id, temperature_c, systolic_bp, diastolic_bp,
      heart_rate, respiratory_rate, oxygen_saturation, weight_kg, height_cm, recorded_by, recorded_by_name, recorded_at)
    VALUES (${q(v.id)}, ${q(patient.id)}, ${round((vt.temp ?? 36.6) + noise('t', 0.6), 1)}, ${Math.round(vt.sys + noise('s', 8))},
      ${Math.round(vt.dia + noise('d', 6))}, ${Math.round(hr + noise('h', 6))}, ${Math.round((patient.age < 12 ? 22 : 16) + noise('r', 4))},
      ${Math.round(97 + noise('o', 3))}, ${round(v.weight + (vt.weightDelta ?? 0) + noise('w', 1.2), 1)}, ${v.height},
      ${q(vitalsBy.id)}, ${q(vitalsBy.name)}, ${at(started + 4 * MIN)});`);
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
    .filter((l) => l.med && !reactsTo(patient.id, l.med));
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
    const nurse = nurseOf(`${key}|${code}|nurse`, doctor.dept_id) ?? { id: doctor.id, name: doctor.name };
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
    const collected = started + 30 * MIN;
    const completed = collected + Math.round(between(`${key}|${code}|tat`, 2, 26)) * 60 * MIN;
    // the last 3 days: some samples not taken yet, some results not ready
    const fresh = Date.now() - started < 3 * DAY;
    const roll = hash01(`${key}|${code}|pending`);
    const status = fresh && roll < 0.3 ? 'ORDERED' : (fresh && roll < 0.6) || completed > Date.now() ? 'SAMPLE_COLLECTED' : 'COMPLETED';
    const done = status === 'COMPLETED';
    const taken = status !== 'ORDERED';
    const urgent = hash01(`${key}|${code}|urgent`) < 0.15;
    const abnormal = done ? values.some((x) => x.flag) : null;
    sql.push(`INSERT INTO lab_orders (id, encounter_id, patient_id, patient_name, patient_mrn, department_id,
        ordered_by, ordered_by_name, test_code, test_name, priority, status, sample_collected_at, sample_collected_by,
        sample_collected_by_name, result_value, result_summary, is_abnormal, completed_at, completed_by, completed_by_name,
        created_at, updated_at)
      VALUES (${q(orderId)}, ${q(v.id)}, ${q(patient.id)}, ${q(patient.name)}, ${q(patient.mrn)}, ${q(doctor.dept_id)},
        ${q(doctor.id)}, ${q(doctor.name)}, ${q(code)}, ${q(test.name)}, '${urgent ? 'URGENT' : 'ROUTINE'}', '${status}',
        ${taken ? at(collected) : 'NULL'}, ${taken ? q(nurse.id) : 'NULL'}, ${taken ? q(nurse.name) : 'NULL'},
        ${done && values.length === 1 ? q(values[0].value.toFixed(values[0].decimals)) : 'NULL'},
        NULL, ${abnormal === null ? 'NULL' : abnormal}, ${done ? at(completed) : 'NULL'}, ${done ? q(nurse.id) : 'NULL'},
        ${done ? q(nurse.name) : 'NULL'}, ${at(started + 12 * MIN)}, ${at(done ? completed : taken ? collected : started + 12 * MIN)});`);
    if (done) values.forEach((x, position) => {
      sql.push(`INSERT INTO lab_result_values (lab_order_id, parameter_code, name_en, value, unit, ref_low, ref_high, flag, position)
        VALUES (${q(orderId)}, ${q(x.code)}, ${q(x.name_en)}, ${x.value}, ${q(x.unit)}, ${q(x.ref_low)}, ${q(x.ref_high)}, ${q(x.flag)}, ${position});`);
    });
    counts.labs++;
  }
}
psql('record_db', `BEGIN;\n${sql.join('\n')}\nCOMMIT;`);
if (attached.length > 0) {
  psql(
    'appointment_db',
    `UPDATE appointments a SET encounter_id = v.e::uuid FROM (VALUES ${attached.map(([a, e]) => `(${q(a)}, ${q(e)})`).join(',')}) v(a, e)
     WHERE a.id = v.a::uuid;`,
  );
}

const skipped = historySkipped;
console.log(
  `Done: ${chosen.length} patients, ${counts.visits} visits, ${counts.vitals} vital sets, ` +
    `${counts.diagnoses} diagnoses, ${counts.prescriptions} prescriptions, ${counts.labs} lab orders; ` +
    `${attached.length} visits for the last weeks' completed appointments` +
    (skipped ? ` (${skipped} visits skipped: the doctor or patient was busy then)` : ''),
);
