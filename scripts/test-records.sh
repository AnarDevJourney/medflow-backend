#!/bin/bash
# End-to-end checks of the patient's medical history and the clinical
# statistics (phase 8.5) through the gateway: who may read, timeline (newest
# first, primary diagnosis, counts without cancelled), vitals (oldest
# first), lab results (cancelled left out, values + flags), active
# medications (cancelled and finished ones left out), top diagnoses (range,
# validation, counts only) and the lab statistics (department filter).
# Needs the Docker stack: ./scripts/run-all.sh, then ./scripts/test-records.sh
# Creates a test patient + appointments and deletes them.
cd "$(dirname "${BASH_SOURCE[0]}")/.."
API=http://localhost:3000/api/v1
E=$API/encounters
R=$API/records
D=$(mktemp -d)
DC="docker compose"
PASS=0; FAIL=0
check() {
  if [ "$2" = "$3" ]; then echo "  ✓ $1"; PASS=$((PASS+1)); else echo "  ✗ $1 (expected $2, got $3)"; FAIL=$((FAIL+1)); fi
}
code() { curl -s -o $D/body -w '%{http_code}' "$@"; }
as_admin() { code -b $D/admin "$@"; }
as() { local t=$1; shift; code -b "access_token=$t" "$@"; }
j() { jq -c "(.data // .) | $1" $D/body; }
q() { $DC exec -T postgres psql -U medflow -d "$1" -tAc "$2"; }
aq() { q appointment_db "$1"; }
rq() { q record_db "$1"; }
redis_flush_rl() { $DC exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
uuid() { cat /proc/sys/kernel/random/uuid; }
TAG=$(tr -dc 'a-z' </dev/urandom | head -c 6)
SUR="Zt${TAG}rc"
at() { date -u -d "TZ=\"Asia/Baku\" $1 $2" +%Y-%m-%dT%H:%M:%SZ; }
TODAY=$(TZ=Asia/Baku date +%F)
post() { as $1 -X POST "$2" -H 'content-type: application/json' -d "$3"; }
patch() { as $1 -X PATCH "$2" -H 'content-type: application/json' -d "${3:-{\}}"; }
cleanup() {
  # closed test visits become invoices (billing) and accountant notifications
  q billing_db "delete from outbox_events where aggregate_id in (select id from invoices where patient_name like '% Zt%')" >/dev/null
  q billing_db "delete from invoices where patient_name like '% Zt%'" >/dev/null
  q notification_db "delete from notifications where type='INVOICE_CREATED' and params->>'name' like '% Zt%'" >/dev/null
  rq "delete from outbox_events where aggregate_id in (select id from encounters where patient_name like '% Zt%')" >/dev/null
  rq "delete from encounters where patient_name like '% Zt%'" >/dev/null
  aq "delete from appointments where patient_name like '% Zt%'" >/dev/null
  q patient_db "delete from outbox_events where aggregate_id in (select id from patients where last_name like 'Zt%')" >/dev/null
  q patient_db "delete from patients where last_name like 'Zt%'" >/dev/null
}

echo "Setup"
redis_flush_rl
cleanup
check "admin login" 200 "$(code -c $D/admin -X POST $API/auth/login \
  -H 'content-type: application/json' -d '{"email":"admin@medflow.az","password":"Admin12345"}')"
SECRET=$(grep '^JWT_ACCESS_SECRET=' .env | cut -d= -f2)
tok() { node scripts/lib/sign-token.mjs "$SECRET" "${2:-$(uuid)}" $1 600; }
DOC_ID=$(uuid); DOC=$(tok DOCTOR $DOC_ID)
NUR=$(tok NURSE); REC=$(tok RECEPTIONIST); ADM=$(tok ADMIN); ACC=$(tok ACCOUNTANT)
CARD=$(q staff_db "select id from departments where code='CARD'")
NEURO=$(q staff_db "select id from departments where code='NEURO'")
as_admin -X POST $API/patients -H 'content-type: application/json' \
  -d "{\"firstName\":\"Nigar\",\"lastName\":\"$SUR\",\"dateOfBirth\":\"1975-05-05\",\"gender\":\"FEMALE\",\"phone\":\"+994 50 000 00 04\"}" >/dev/null
P1=$(j .id | tr -d '"'); MRN=$(j .mrn | tr -d '"')
ins() { # ins <HH:MM> → CHECKED_IN appointment today (CARD)
  aq "insert into appointments (patient_id, doctor_id, department_id, patient_name, patient_mrn, patient_phone, doctor_name, department_name, department_code, starts_at, ends_at, type, status, checked_in_at, created_by)
      values ('$P1', '$DOC_ID', '$CARD', 'Nigar $SUR', '$MRN', '+994 50 000 00 04', 'Zaur Testov', 'Cardiology', 'CARD',
              '$(at $TODAY $1)', '$(at $TODAY $1)'::timestamptz + interval '1 minute', 'CONSULTATION', 'CHECKED_IN', now(), '$DOC_ID') returning id" | head -1
}
mid() { rq "select id from medications where name='$1' and form='${2:-TABLET}'"; }
# Visit 1 (closed): I10 + E78.5, amlodipine (30 d) + a cancelled prescription,
# LIPID completed (high), CBC cancelled
A1=$(ins 00:31); post $DOC $E "{\"appointmentId\":\"$A1\"}" >/dev/null; V1=$(j .id | tr -d '"')
patch $DOC $E/$V1 '{"chiefComplaint":"Headache"}' >/dev/null
post $DOC $E/$V1/vitals '{"systolicBp":160,"diastolicBp":100,"weightKg":80}' >/dev/null
post $DOC $E/$V1/diagnoses '{"icd10Code":"I10"}' >/dev/null
post $DOC $E/$V1/diagnoses '{"icd10Code":"E78.5"}' >/dev/null
post $DOC $E/$V1/prescriptions "{\"items\":[{\"medicationId\":\"$(mid Amlodipine)\",\"dosage\":\"5 mg\",\"frequency\":\"once a day\",\"durationDays\":30}]}" >/dev/null
post $DOC $E/$V1/prescriptions "{\"items\":[{\"medicationId\":\"$(mid Losartan)\",\"dosage\":\"50 mg\",\"frequency\":\"once a day\",\"durationDays\":30}]}" >/dev/null
RXC=$(j '.prescriptions[0].id' | tr -d '"'); patch $DOC $E/$V1/prescriptions/$RXC/cancel >/dev/null
post $DOC $E/$V1/lab-orders '{"testCodes":["LIPID","CBC"]}' >/dev/null
LIP=$(rq "select id from lab_orders where encounter_id='$V1' and test_code='LIPID'")
CBC=$(rq "select id from lab_orders where encounter_id='$V1' and test_code='CBC'")
patch $DOC $API/lab-orders/$CBC/cancel >/dev/null
patch $NUR $API/lab-orders/$LIP/collect >/dev/null
patch $NUR $API/lab-orders/$LIP/result '{"values":[{"parameterCode":"TCHOL","value":6.4},{"parameterCode":"LDL","value":4.1},{"parameterCode":"HDL","value":1.3},{"parameterCode":"TG","value":1.5}]}' >/dev/null
check "visit 1 closed" '"CLOSED"' "$(patch $DOC $E/$V1/close >/dev/null; j .status)"
# Visit 2 (open, later): vitals improved, a 3-day prescription that already ran out
A2=$(ins 00:32); post $DOC $E "{\"appointmentId\":\"$A2\"}" >/dev/null; V2=$(j .id | tr -d '"')
post $DOC $E/$V2/vitals '{"systolicBp":138,"diastolicBp":86}' >/dev/null
post $DOC $E/$V2/prescriptions "{\"items\":[{\"medicationId\":\"$(mid Paracetamol)\",\"dosage\":\"500 mg\",\"frequency\":\"3 times a day\",\"durationDays\":3}]}" >/dev/null
RXOLD=$(j '.prescriptions[0].id' | tr -d '"')
rq "update prescriptions set created_at = now() - interval '5 days' where id='$RXOLD'" >/dev/null
rq "update encounters set started_at = started_at + interval '1 hour' where id='$V2'" >/dev/null
rq "update vital_signs set recorded_at = recorded_at + interval '1 hour' where encounter_id='$V2'" >/dev/null

echo "Who may read"
redis_flush_rl
check "receptionist → 403" 403 "$(as $REC $R/patients/$P1/timeline)"
check "admin → 403 (no clinical data)" 403 "$(as $ADM $R/patients/$P1/vitals)"
check "accountant → 403" 403 "$(as $ACC $R/patients/$P1/medications)"
check "nurse → 200" 200 "$(as $NUR $R/patients/$P1/lab-results)"
check "bad id → 400" 400 "$(as $DOC $R/patients/not-a-uuid/timeline)"
check "unknown patient → empty" '200|[]' "$(as $DOC $R/patients/$(uuid)/timeline)|$(j .)"

echo "Timeline"
check "newest first" "200|2|\"$V2\"|\"$V1\"" "$(as $DOC $R/patients/$P1/timeline)|$(j length)|$(j '.[0].id')|$(j '.[1].id')"
check "  closed visit: primary diagnosis + counts (cancelled not counted)" '"CLOSED"|"I10"|2|1|1|1' \
  "$(j '.[1].status')|$(j '.[1].primaryDiagnosis.icd10Code')|$(j '.[1].diagnosisCount')|$(j '.[1].prescriptionCount')|$(j '.[1].labOrderCount')|$(j '.[1].abnormalLabCount')"
check "  names in every language, complaint, doctor, department" '"Essential (primary) hypertension"|true|"Headache"|"Zaur Testov"|"Cardiology"' \
  "$(j '.[1].primaryDiagnosis.titleEn')|$(j '.[1].primaryDiagnosis.titleAz != null')|$(j '.[1].chiefComplaint')|$(j '.[1].doctorName')|$(j '.[1].departmentName')"
check "  open visit without a diagnosis" '"OPEN"|null|null' "$(j '.[0].status')|$(j '.[0].primaryDiagnosis')|$(j '.[0].closedAt')"

echo "Vitals"
check "oldest first, with the visit" "200|2|160|138|\"$V1\"" \
  "$(as $DOC $R/patients/$P1/vitals)|$(j length)|$(j '.[0].systolicBp')|$(j '.[1].systolicBp')|$(j '.[0].encounterId')"
check "  no height → no BMI" true "$(j '.[0].bmi == null')"

echo "Lab results"
check "cancelled left out, values + flags" '200|1|"LIPID"|"HIGH"|"HIGH"|null' \
  "$(as $DOC $R/patients/$P1/lab-results)|$(j length)|$(j '.[0].testCode')|$(j '.[0].results[0].flag')|$(j '.[0].results[1].flag')|$(j '.[0].results[2].flag')"

echo "Active medications"
check "only the running, not cancelled one" '200|1|"Amlodipine"|"Amlodipin"|true' \
  "$(as $DOC $R/patients/$P1/medications)|$(j length)|$(j '.[0].medicationName')|$(j '.[0].medicationNameAz')|$(j '.[0].endsAt > .[0].startedAt')"
check "  dose, frequency, doctor, visit" "\"5 mg\"|\"once a day\"|\"Zaur Testov\"|\"$V1\"" "$(j '.[0].dosage')|$(j '.[0].frequency')|$(j '.[0].doctorName')|$(j '.[0].encounterId')"

echo "Top diagnoses"
check "doctor → 403" 403 "$(as $DOC $R/stats/top-diagnoses)"
check "nurse → 403" 403 "$(as $NUR $R/stats/top-diagnoses)"
check "bad date → 400" 400 "$(as $ADM "$R/stats/top-diagnoses?from=2026-1-1")"
check "from after to → 400" 400 "$(as $ADM "$R/stats/top-diagnoses?from=2026-12-01&to=2026-11-01")"
check "default: the last 30 days, today included" "200|\"$TODAY\"|true" "$(as $ADM $R/stats/top-diagnoses)|$(j .to)|$(j '.items | length <= 10')"
check "  today's I10 is counted, most frequent first" true "$(j '([.items[] | select(.code == "I10")] | length) == 1 and ([.items[].count] == ([.items[].count] | sort | reverse))')"
check "  counts only — no patients" '["code","count","titleAz","titleEn","titleRu"]' "$(j '.items[0] | keys')"
check "a range before any visit → empty" '200|0|[]' "$(as $ADM "$R/stats/top-diagnoses?from=2000-01-01&to=2000-01-31")|$(j .totalVisits)|$(j .items)"
N0=$(as $ADM "$R/stats/top-diagnoses?from=$TODAY&to=$TODAY" >/dev/null; j .totalVisits)
check "  today's visits include the test visits" true "$([ "$N0" -ge 2 ] && echo true)"

echo "Lab statistics"
check "doctor → 403" 403 "$(as $DOC $R/stats/lab)"
check "admin → 403" 403 "$(as $ADM $R/stats/lab)"
check "nurse → 14 days, oldest first, today last" "200|14|\"$TODAY\"" "$(as $NUR $R/stats/lab)|$(j '.daily | length')|$(j '.daily[13].date')"
check "  today's result counted (Cardiology)" true "$(as $NUR "$R/stats/lab?departmentId=$CARD" >/dev/null; j '.completedToday >= 1 and .completed30d >= 1 and .avgTurnaroundMinutes != null and .daily[13].abnormal >= 1')"
check "  another department has its own numbers" true "$(as $NUR "$R/stats/lab?departmentId=$NEURO" >/dev/null; j '.open | has("ordered")')"
check "  bad department → 400" 400 "$(as $NUR "$R/stats/lab?departmentId=x")"

cleanup
rm -rf $D
echo
echo "PASS $PASS  FAIL $FAIL"
[ $FAIL -eq 0 ]
