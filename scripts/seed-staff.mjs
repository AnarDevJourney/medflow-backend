#!/usr/bin/env node
// Demo staff for a clean database (after scripts/reset-demo.sh):
// departments, 20 accounts in every role, work profiles, weekly schedules
// and time off. Everything goes through the gateway the way the admin
// would do it — invite → the email in Mailpit → accept with a password —
// so staff profiles, the action history and notifications are real.
// Every account gets the password SEED_ADMIN_PASSWORD from .env.
//
// Usage (Docker stack running, empty data): node scripts/seed-staff.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const API = 'http://localhost:3000/api/v1';
const MAILPIT = 'http://localhost:8025/api/v1';
const PASSWORD = readFileSync('.env', 'utf8').match(/^SEED_ADMIN_PASSWORD=(.+)$/m)?.[1]?.trim() ?? 'Admin12345';
const ADMIN = { email: 'admin@medflow.az', password: PASSWORD };

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const flushRateLimit = () =>
  sh('docker', ['compose', 'exec', '-T', 'redis', 'sh', '-c', "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;
async function call(method, path, { cookie, body } = {}) {
  if (++calls % 60 === 0) flushRateLimit();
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

// The invite link only travels by email — read it from Mailpit
async function inviteToken(email) {
  for (let i = 0; i < 80; i++) {
    const search = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${email}`)}&limit=1`).then((r) => r.json());
    const id = search.messages?.[0]?.ID;
    if (id) {
      const msg = await fetch(`${MAILPIT}/message/${id}`).then((r) => r.json());
      const token = `${msg.HTML ?? ''} ${msg.Text ?? ''}`.match(/token=([A-Za-z0-9_-]+)/)?.[1];
      if (token) return token;
    }
    await sleep(250);
  }
  throw new Error(`No invite email for ${email}`);
}

// ── data ────────────────────────────────────────────────────────────────────
const DEPARTMENTS = [
  { code: 'GEN', name: 'Ümumi təbabət', description: 'Terapevt və ailə həkimi qəbulu, ilkin müayinə və yönləndirmə.', location: 'A korpusu, 1-ci mərtəbə', phone: '+994 12 555 10 10' },
  { code: 'CARD', name: 'Kardiologiya', description: 'Ürək-damar xəstəliklərinin diaqnostikası və müalicəsi, EKQ.', location: 'A korpusu, 2-ci mərtəbə', phone: '+994 12 555 10 20' },
  { code: 'NEURO', name: 'Nevrologiya', description: 'Baş ağrısı, başgicəllənmə, periferik sinir sistemi xəstəlikləri.', location: 'B korpusu, 2-ci mərtəbə', phone: '+994 12 555 10 30' },
  { code: 'PED', name: 'Pediatriya', description: '0–17 yaş uşaqların müayinəsi və müalicəsi.', location: 'C korpusu, 1-ci mərtəbə', phone: '+994 12 555 10 40' },
  { code: 'ORTH', name: 'Ortopediya və travmatologiya', description: 'Oynaq, sümük və onurğa problemləri, travmalar.', location: 'B korpusu, 1-ci mərtəbə', phone: '+994 12 555 10 50' },
  { code: 'PHYS', name: 'Fizioterapiya', description: 'Reabilitasiya və fizioterapiya (müvəqqəti bağlıdır).', location: 'C korpusu, zirzəmi', phone: '+994 12 555 10 60', close: true },
];

// days: [ISO weekday 1–7, start, end, slot]
const weekdays = (start, end, slot, days = [1, 2, 3, 4, 5]) => days.map((d) => [d, start, end, slot]);
const STAFF = [
  // doctors
  { first: 'Rəşad', last: 'Əliyev', email: 'rashad.aliyev', role: 'DOCTOR', dept: 'GEN', title: 'Həkim-terapevt', spec: 'Daxili xəstəliklər', hire: '2015-09-01',
    bio: '15 illik təcrübəyə malik terapevt. Hipertoniya və şəkərli diabetin ambulator idarə olunması üzrə ixtisaslaşıb.',
    schedule: [...weekdays('09:00', '17:00', 30), [6, '09:00', '14:00', 30]] },
  { first: 'Günel', last: 'Hüseynova', email: 'gunel.huseynova', role: 'DOCTOR', dept: 'GEN', title: 'Ailə həkimi', spec: 'Ailə təbabəti', hire: '2019-02-11',
    bio: 'Ailə həkimi. Profilaktik müayinələr və xroniki xəstəliklərin izlənməsi.',
    schedule: [...weekdays('09:00', '17:00', 30, [1, 2, 4, 5]), [7, '10:00', '17:00', 30]] },
  { first: 'Elnur', last: 'Məmmədov', email: 'elnur.mammadov', role: 'DOCTOR', dept: 'CARD', title: 'Şöbə müdiri, kardioloq', spec: 'Kardiologiya', hire: '2011-03-15',
    bio: 'Kardiologiya şöbəsinin müdiri, tibb elmləri namizədi. İşemik ürək xəstəliyi və ürək çatışmazlığı.',
    schedule: weekdays('09:00', '16:00', 30) },
  { first: 'Aysel', last: 'Qasımova', email: 'aysel.gasimova', role: 'DOCTOR', dept: 'CARD', title: 'Həkim-kardioloq', spec: 'Kardiologiya, exokardioqrafiya', hire: '2018-10-01',
    bio: 'Kardioloq. Arterial hipertenziya, ritm pozğunluqları, exokardioqrafiya.',
    schedule: weekdays('10:00', '18:00', 30) },
  { first: 'Tural', last: 'Babayev', email: 'tural.babayev', role: 'DOCTOR', dept: 'NEURO', title: 'Həkim-nevroloq', spec: 'Nevrologiya', hire: '2016-06-20',
    bio: 'Nevroloq. Miqren, bel-boyun ağrıları və periferik neyropatiyalar.',
    schedule: weekdays('09:00', '16:00', 30) },
  { first: 'Nərmin', last: 'Kərimova', email: 'narmin.karimova', role: 'DOCTOR', dept: 'NEURO', title: 'Həkim-nevroloq', spec: 'Nevrologiya, yuxu pozğunluqları', hire: '2021-01-18',
    bio: 'Nevroloq. Yuxu pozğunluqları və başgicəllənmə. Həftədə üç gün qəbul edir.',
    schedule: weekdays('09:00', '15:00', 30, [1, 3, 5]) },
  { first: 'Səbinə', last: 'Rzayeva', email: 'sabina.rzayeva', role: 'DOCTOR', dept: 'PED', title: 'Həkim-pediatr', spec: 'Pediatriya', hire: '2014-09-01',
    bio: 'Pediatr. Erkən yaş uşaqların inkişafının izlənməsi, respirator infeksiyalar.',
    schedule: weekdays('09:00', '15:00', 20) },
  { first: 'Kamran', last: 'Nəsirov', email: 'kamran.nasirov', role: 'DOCTOR', dept: 'PED', title: 'Həkim-pediatr', spec: 'Pediatriya, uşaq allerqologiyası', hire: '2020-04-06',
    bio: 'Pediatr və uşaq allerqoloqu. Həftə sonu növbətçi həkim.',
    schedule: [...weekdays('12:00', '18:00', 20, [2, 3, 4]), [7, '10:00', '16:00', 20]] },
  { first: 'Orxan', last: 'Cəfərov', email: 'orkhan.jafarov', role: 'DOCTOR', dept: 'ORTH', title: 'Ortoped-travmatoloq', spec: 'Ortopediya və travmatologiya', hire: '2017-08-14',
    bio: 'Ortoped-travmatoloq. İdman travmaları, diz və çiyin oynağının problemləri.',
    schedule: weekdays('10:00', '18:00', 30) },
  // nurses (each works in a department's lab queue)
  { first: 'Lalə', last: 'Abbasova', email: 'lala.abbasova', role: 'NURSE', dept: 'GEN', title: 'Baş tibb bacısı', hire: '2012-05-02' },
  { first: 'Fidan', last: 'Orucova', email: 'fidan.orujova', role: 'NURSE', dept: 'CARD', title: 'Tibb bacısı', hire: '2019-11-11' },
  { first: 'Könül', last: 'Vəliyeva', email: 'konul.valiyeva', role: 'NURSE', dept: 'NEURO', title: 'Tibb bacısı', hire: '2020-03-02' },
  { first: 'Aynur', last: 'Səfərova', email: 'aynur.safarova', role: 'NURSE', dept: 'PED', title: 'Tibb bacısı', hire: '2016-09-15' },
  { first: 'Gülnar', last: 'Bayramova', email: 'gulnar.bayramova', role: 'NURSE', dept: 'ORTH', title: 'Tibb bacısı', hire: '2022-07-01' },
  // front desk
  { first: 'Nigar', last: 'Paşayeva', email: 'nigar.pashayeva', role: 'RECEPTIONIST', title: 'Qeydiyyatçı', hire: '2018-01-15' },
  { first: 'Murad', last: 'Zeynalov', email: 'murad.zeynalov', role: 'RECEPTIONIST', title: 'Qeydiyyatçı', hire: '2023-02-01' },
  // accounting
  { first: 'Samir', last: 'Novruzov', email: 'samir.novruzov', role: 'ACCOUNTANT', title: 'Baş mühasib', hire: '2013-04-01' },
  { first: 'Ülviyyə', last: 'Rəhimova', email: 'ulviyya.rahimova', role: 'ACCOUNTANT', title: 'Mühasib-kassir', hire: '2021-09-01' },
  // edge cases: a deactivated account and an invite that was never accepted
  { first: 'Elvin', last: 'Süleymanov', email: 'elvin.suleymanov', role: 'RECEPTIONIST', title: 'Qeydiyyatçı', hire: '2022-03-01', deactivate: true },
  { first: 'Vüsal', last: 'Mustafayev', email: 'vusal.mustafayev', role: 'DOCTOR', dept: 'ORTH', title: 'Ortoped-travmatoloq', pending: true },
];

// ISO date `n` days from today (clinic calendar)
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku' }).format(new Date());
const day = (n) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// ISO weekday (1 = Monday) of the week `weeks` from this one
const isoToday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
const wd = (weeks, iso) => day(weeks * 7 + iso - isoToday);
const TIME_OFF = [
  { email: 'aysel.gasimova', type: 'VACATION', from: wd(1, 1), to: wd(1, 5), reason: 'İllik məzuniyyət' },
  { email: 'orkhan.jafarov', type: 'DAY_OFF', from: wd(1, 3), to: wd(1, 3), reason: 'Şəxsi səbəb' },
  { email: 'elnur.mammadov', type: 'TRAINING', from: wd(3, 1), to: wd(3, 3), reason: 'Kardiologiya üzrə ixtisasartırma kursu' },
  { email: 'sabina.rzayeva', type: 'SICK_LEAVE', from: wd(-2, 1), to: wd(-2, 3), reason: 'Xəstəlik vərəqəsi' },
  { email: 'tural.babayev', type: 'TRAINING', from: wd(-1, 1), to: wd(-1, 2), reason: 'Nevrologiya konfransı' },
];

// ── run ─────────────────────────────────────────────────────────────────────
flushRateLimit();
const login = await call('POST', '/auth/login', { body: ADMIN });
if (login.status !== 200) throw new Error(`Admin login failed (${login.status}) — run scripts/reset-demo.sh first`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

// departments
const deptId = {};
for (const d of DEPARTMENTS) {
  const { close, ...body } = d;
  const created = must(await call('POST', '/departments', { cookie, body }), `department ${d.code}`);
  deptId[d.code] = created.id;
  if (close) must(await call('PATCH', `/departments/${created.id}`, { cookie, body: { isActive: false } }), `close ${d.code}`);
}
console.log(`Departments: ${DEPARTMENTS.length} (${DEPARTMENTS.filter((d) => d.close).length} closed)`);

// admin's own profile
await call('PATCH', '/staff/me', { cookie, body: { phone: '+994 50 200 00 01', bio: 'Sistem administratoru.' } });

const users = {};
let license = 1040;
for (const s of STAFF) {
  const email = `${s.email}@medflow.az`;
  const invited = must(
    await call('POST', '/users', {
      cookie,
      body: { email, firstName: s.first, lastName: s.last, role: s.role, departmentId: s.dept ? deptId[s.dept] : undefined, title: s.title },
    }),
    `invite ${email}`,
  );
  const userId = invited.id;
  users[s.email] = userId;
  if (s.pending) continue;

  const token = await inviteToken(email);
  must(await call('POST', '/auth/accept-invite', { body: { token, password: PASSWORD } }), `accept ${email}`);

  // the staff profile comes from the user.invited event — wait for it
  for (let i = 0; i < 40; i++) {
    if ((await call('GET', `/staff/${userId}`, { cookie })).status === 200) break;
    await sleep(250);
  }
  const phone = `+994 ${['50', '55', '70', '77'][license % 4]} ${300 + (license % 600)} ${String(10 + (license % 89)).padStart(2, '0')} ${String(license % 100).padStart(2, '0')}`;
  must(
    await call('PATCH', `/staff/${userId}`, {
      cookie,
      body: {
        phone,
        hireDate: s.hire ?? null,
        ...(s.role === 'DOCTOR' ? { specialization: s.spec, licenseNumber: `AZ-MED-${license}`, bio: s.bio } : {}),
        ...(s.role === 'NURSE' ? { licenseNumber: `AZ-NRS-${license}` } : {}),
      },
    }),
    `profile ${email}`,
  );
  license += 7;

  if (s.schedule) {
    must(
      await call('PUT', `/schedules/${userId}`, {
        cookie,
        body: { days: s.schedule.map(([dayOfWeek, startTime, endTime, slotMinutes]) => ({ dayOfWeek, startTime, endTime, slotMinutes })) },
      }),
      `schedule ${email}`,
    );
  }
  if (s.deactivate) must(await call('PATCH', `/users/${userId}/deactivate`, { cookie }), `deactivate ${email}`);
}
console.log(`Accounts: ${STAFF.length + 1} (1 deactivated, 1 invite not accepted yet)`);

for (const t of TIME_OFF) {
  const r = await call('POST', '/time-off', { cookie, body: { userId: users[t.email], type: t.type, startDate: t.from, endDate: t.to, reason: t.reason } });
  if (r.status >= 300) console.warn(`  time off ${t.email} ${t.from}: ${r.status} ${r.error?.message}`);
}
console.log(`Time off: ${TIME_OFF.length} entries`);
flushRateLimit();
