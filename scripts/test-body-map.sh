#!/bin/bash
# End-to-end checks of the body map (3D phase) through the gateway.
# Marks in a visit: only the visit's doctor (encounters.manage), open visits
# only, region / side / type / severity validation, a side for paired parts,
# pain score only for pain, the point all-or-nothing, edit (type, severity,
# score, note — never the place), remove, 50 per visit, closed visit
# read-only. The patient's map over visits (records.read): grouped by
# region + side with the number of visits. Events + history carry no
# clinical detail.
# Needs the Docker stack: ./scripts/run-all.sh, then ./scripts/test-body-map.sh
# Creates a test patient + appointments and deletes them (history rows stay).
cd "$(dirname "${BASH_SOURCE[0]}")/.."
API=http://localhost:3000/api/v1
E=$API/encounters
D=$(mktemp -d)
DC="docker compose"
PASS=0; FAIL=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "  ✓ $1"; PASS=$((PASS+1)); else echo "  ✗ $1 (expected $2, got $3)"; FAIL=$((FAIL+1)); fi
}
code() { curl -s -o $D/body -w '%{http_code}' "$@"; }
as_admin() { code -b $D/admin "$@"; }
as() { local t=$1; shift; code -b "access_token=$t" "$@"; }
j() { jq -c "(.data // .) | $1" $D/body; }
q() { $DC exec -T postgres psql -U medflow -d "$1" -tAc "$2"; }
aq() { q appointment_db "$1"; }
rq() { q record_db "$1"; }
hq() { q notification_db "$1"; }
redis_flush_rl() { $DC exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
uuid() { cat /proc/sys/kernel/random/uuid; }
TAG=$(tr -dc 'a-z' </dev/urandom | head -c 6)
SUR="Zt${TAG}bm"
at() { date -u -d "TZ=\"Asia/Baku\" $1 $2" +%Y-%m-%dT%H:%M:%SZ; }
TODAY=$(TZ=Asia/Baku date +%F)
YESTERDAY=$(TZ=Asia/Baku date -d yesterday +%F)
wait_for() {
  local v
  for _ in $(seq 1 40); do v=$(q "$2" "$3"); [ "$v" = "$1" ] && break; sleep 0.5; done
  echo "$v"
}
start() { as $1 -X POST $E -H 'content-type: application/json' -d "{\"appointmentId\":\"$2\"}"; }
bf() { as $1 -X POST $E/$2/body-findings -H 'content-type: application/json' -d "$3"; }
bfp() { as $1 -X PATCH $E/$2/body-findings/$3 -H 'content-type: application/json' -d "$4"; }
bfd() { as $1 -X DELETE $E/$2/body-findings/$3; }
map() { as $1 "$API/records/patients/$2/body-map"; }
cleanup() {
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
ADMIN_PASSWORD=$(sed -n 's/^SEED_ADMIN_PASSWORD=//p' .env 2>/dev/null | tr -d '[:space:]'); ADMIN_PASSWORD=${ADMIN_PASSWORD:-Admin12345}
check "admin login" 200 "$(code -c $D/admin -X POST $API/auth/login \
  -H 'content-type: application/json' -d "{\"email\":\"admin@medflow.az\",\"password\":\"$ADMIN_PASSWORD\"}")"
SECRET=$(grep '^JWT_ACCESS_SECRET=' .env | cut -d= -f2)
tok() { node scripts/lib/sign-token.mjs "$SECRET" "${2:-$(uuid)}" $1 600; }
DOC_ID=$(uuid); DOC=$(tok DOCTOR $DOC_ID); DOC2=$(tok DOCTOR)
NUR=$(tok NURSE); REC=$(tok RECEPTIONIST); ACC=$(tok ACCOUNTANT); ADM=$(tok ADMIN)
ORTH=$(q staff_db "select id from departments where code='ORTH'")
as_admin -X POST $API/patients -H 'content-type: application/json' \
  -d "{\"firstName\":\"Rauf\",\"lastName\":\"$SUR\",\"dateOfBirth\":\"1979-06-12\",\"gender\":\"MALE\",\"phone\":\"+994 50 000 00 02\"}" >/dev/null
P1=$(j .id | tr -d '"'); MRN=$(j .mrn | tr -d '"')
check "test patient registered" true "$([ -n "$P1" ] && echo true)"
ins() { # ins <date> <HH:MM> → appointment id (CHECKED_IN, ORTH)
  aq "insert into appointments (patient_id, doctor_id, department_id, patient_name, patient_mrn, patient_phone, doctor_name, department_name, department_code, starts_at, ends_at, type, status, checked_in_at, created_by)
      values ('$P1', '$DOC_ID', '$ORTH', 'Rauf $SUR', '$MRN', '+994 50 000 00 02', 'Zaur Testov', 'Orthopedics', 'ORTH',
              '$(at $1 $2)', '$(at $1 $2)'::timestamptz + interval '1 minute', 'CONSULTATION', 'CHECKED_IN', now(), '$DOC_ID') returning id" | head -1
}
A1=$(ins $TODAY 00:01); A2=$(ins $TODAY 00:02)
start $DOC $A1 >/dev/null; V1=$(j .id | tr -d '"')
check "a new visit has an empty body map" '[]' "$(j .bodyFindings)"
start $DOC $A2 >/dev/null; V2=$(j .id | tr -d '"')
# V1 counts as the older visit
rq "update encounters set started_at = '$(at $YESTERDAY 10:00)' where id='$V1'" >/dev/null

KNEE='{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MODERATE","painScore":6,"note":"  Worse on stairs ","point":{"x":0.12,"y":0.48,"z":0.08}}'

echo "Who may mark"
redis_flush_rl
check "nurse → 403" 403 "$(bf $NUR $V1 "$KNEE")"
check "receptionist → 403" 403 "$(bf $REC $V1 "$KNEE")"
check "accountant → 403" 403 "$(bf $ACC $V1 "$KNEE")"
check "admin → 403" 403 "$(bf $ADM $V1 "$KNEE")"
check "another doctor → 403" 403 "$(bf $DOC2 $V1 "$KNEE")"
check "unknown visit → 404" 404 "$(bf $DOC $(uuid) "$KNEE")"

echo "Validation"
redis_flush_rl
check "unknown region → 400" 400 "$(bf $DOC $V1 '{"region":"TAIL","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD"}')"
check "bad side → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"UP","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD"}')"
check "bad surface → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"SIDE","findingType":"PAIN","severity":"MILD"}')"
check "no type → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","severity":"MILD"}')"
check "no severity → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN"}')"
check "pain score 11 → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD","painScore":11}')"
check "pain score as text → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD","painScore":"5"}')"
check "a point without z → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD","point":{"x":0,"y":0}}')"
check "a point out of range → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD","point":{"x":0,"y":99,"z":0}}')"
check "unknown field → 400" 400 "$(bf $DOC $V1 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD","snomed":"72696002"}')"
check "a too long note → 400" 400 "$(bf $DOC $V1 "{\"region\":\"KNEE\",\"side\":\"LEFT\",\"surface\":\"ANTERIOR\",\"findingType\":\"PAIN\",\"severity\":\"MILD\",\"note\":\"$(head -c 1001 /dev/zero | tr '\0' a)\"}")"
check "a knee in the midline → 422 SIDE_REQUIRED" '422|"SIDE_REQUIRED"' \
  "$(bf $DOC $V1 '{"region":"KNEE","side":"MIDLINE","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD"}')|$(j .error.details.reason)"
check "a pain score on a rash → 422 PAIN_SCORE_NOT_PAIN" '422|"PAIN_SCORE_NOT_PAIN"' \
  "$(bf $DOC $V1 '{"region":"CHEST","side":"MIDLINE","surface":"ANTERIOR","findingType":"RASH","severity":"MILD","painScore":3}')|$(j .error.details.reason)"
check "  nothing saved" 0 "$(rq "select count(*) from body_findings where encounter_id='$V1'")"

echo "Marks in a visit"
redis_flush_rl
check "pain in the left knee → 201 with the whole visit" '201|1|"KNEE"|"LEFT"|"ANTERIOR"|"PAIN"|"MODERATE"|6|"Worse on stairs"' \
  "$(bf $DOC $V1 "$KNEE")|$(j '.bodyFindings | length')|$(j '.bodyFindings[0].region')|$(j '.bodyFindings[0].side')|$(j '.bodyFindings[0].surface')|$(j '.bodyFindings[0].findingType')|$(j '.bodyFindings[0].severity')|$(j '.bodyFindings[0].painScore')|$(j '.bodyFindings[0].note')"
check "  the point on the model" '{"x":0.12,"y":0.48,"z":0.08}' "$(j '.bodyFindings[0].point')"
K1=$(j '.bodyFindings[0].id' | tr -d '"')
check "a rash on the chest from the 2D diagram (no point), midline allowed" '201|2|null' \
  "$(bf $DOC $V1 '{"region":"CHEST","side":"MIDLINE","surface":"ANTERIOR","findingType":"RASH","severity":"MILD"}')|$(j '.bodyFindings | length')|$(j '.bodyFindings[1].point')"
C1=$(j '.bodyFindings[1].id' | tr -d '"')
check "the nurse reads them with the visit" '200|2' "$(as $NUR $E/$V1)|$(j '.bodyFindings | length')"

echo "Edit and remove"
redis_flush_rl
check "edit: severe pain 8, note cleared" '200|"SEVERE"|8|null' \
  "$(bfp $DOC $V1 $K1 '{"severity":"SEVERE","painScore":8,"note":"  "}')|$(j '.bodyFindings[0].severity')|$(j '.bodyFindings[0].painScore')|$(j '.bodyFindings[0].note')"
check "edit: pain → swelling drops the score" '200|"SWELLING"|null' \
  "$(bfp $DOC $V1 $K1 '{"findingType":"SWELLING"}')|$(j '.bodyFindings[0].findingType')|$(j '.bodyFindings[0].painScore')"
check "edit: a score on swelling → 422" 422 "$(bfp $DOC $V1 $K1 '{"painScore":4}')"
check "edit: back to pain with a score" '200|"PAIN"|5' \
  "$(bfp $DOC $V1 $K1 '{"findingType":"PAIN","painScore":5}')|$(j '.bodyFindings[0].findingType')|$(j '.bodyFindings[0].painScore')"
check "edit: the place can't change (region) → 400" 400 "$(bfp $DOC $V1 $K1 '{"region":"HIP"}')"
check "edit: another doctor → 403" 403 "$(bfp $DOC2 $V1 $K1 '{"severity":"MILD"}')"
check "edit: a mark of another visit → 404" 404 "$(bfp $DOC $V2 $K1 '{"severity":"MILD"}')"
check "remove the rash → 200, one left" '200|1' "$(bfd $DOC $V1 $C1)|$(j '.bodyFindings | length')"
check "remove it again → 404" 404 "$(bfd $DOC $V1 $C1)"
check "remove: nurse → 403" 403 "$(bfd $NUR $V1 $K1)"

echo "Closed visit is read-only"
redis_flush_rl
as $DOC -X PATCH $E/$V1 -H 'content-type: application/json' -d '{"chiefComplaint":"Knee pain"}' >/dev/null
as $DOC -X POST $E/$V1/diagnoses -H 'content-type: application/json' -d '{"icd10Code":"M17.1"}' >/dev/null
check "close the visit" 200 "$(as $DOC -X PATCH $E/$V1/close)"
check "add on a closed visit → 409" '409|"INVALID_STATUS"' "$(bf $DOC $V1 "$KNEE")|$(j .error.code)"
check "edit on a closed visit → 409" 409 "$(bfp $DOC $V1 $K1 '{"severity":"MILD"}')"
check "remove on a closed visit → 409" 409 "$(bfd $DOC $V1 $K1)"
check "  still readable" '200|1' "$(as $DOC $E/$V1)|$(j '.bodyFindings | length')"

echo "The patient's map over visits"
redis_flush_rl
bf $DOC $V2 '{"region":"KNEE","side":"LEFT","surface":"ANTERIOR","findingType":"PAIN","severity":"MILD","painScore":3}' >/dev/null
bf $DOC $V2 '{"region":"KNEE","side":"LEFT","surface":"POSTERIOR","findingType":"SWELLING","severity":"MILD"}' >/dev/null
check "a right shoulder bruise too" 201 "$(bf $DOC $V2 '{"region":"SHOULDER","side":"RIGHT","surface":"POSTERIOR","findingType":"BRUISE","severity":"MODERATE"}')"
check "receptionist → 403" 403 "$(map $REC $P1)"
check "accountant → 403" 403 "$(map $ACC $P1)"
check "nurse → 200, two places" '200|2' "$(map $NUR $P1)|$(j length)"
check "  the left knee first: 2 visits, 3 marks, newest visit first" '"KNEE"|"LEFT"|2|3|true' \
  "$(j '.[0].region')|$(j '.[0].side')|$(j '.[0].visitCount')|$(j '.[0].findings | length')|$(j '.[0].findings[0].encounterStartedAt >= .[0].findings[2].encounterStartedAt')"
check "  first / last seen span both visits" true "$(j '.[0].firstSeenAt < .[0].lastSeenAt')"
check "  who and where for each mark" '"Zaur Testov"|"Orthopedics"' "$(j '.[0].findings[0].doctorName')|$(j '.[0].findings[0].departmentName')"
check "  then the right shoulder: 1 visit" '"SHOULDER"|"RIGHT"|1' "$(j '.[1].region')|$(j '.[1].side')|$(j '.[1].visitCount')"
check "a patient without marks → []" '200|[]' "$(map $NUR $(uuid))|$(j .)"

echo "At most 50 marks in a visit"
redis_flush_rl
rq "insert into body_findings (encounter_id, patient_id, region, side, surface, finding_type, severity, created_by)
    select '$V2', '$P1', 'HAND', 'LEFT', 'ANTERIOR', 'WOUND', 'MILD', '$DOC_ID' from generate_series(1, 47)" >/dev/null
check "the 51st → 422 TOO_MANY_FINDINGS" '422|"TOO_MANY_FINDINGS"|50' \
  "$(bf $DOC $V2 '{"region":"FOOT","side":"RIGHT","surface":"ANTERIOR","findingType":"WOUND","severity":"MILD"}')|$(j .error.details.reason)|$(rq "select count(*) from body_findings where encounter_id='$V2'")"
rq "delete from body_findings where encounter_id='$V2' and region='HAND'" >/dev/null

echo "Events and history (no clinical detail)"
check "outbox: recorded ×5, removed ×1" '5|1' \
  "$(rq "select count(*) from outbox_events where event_type='body_finding.recorded' and aggregate_id in ('$V1','$V2')")|$(rq "select count(*) from outbox_events where event_type='body_finding.removed' and aggregate_id='$V1'")"
check "  payload: who and which visit only" '["doctorId","doctorName","encounterId","findingId","patientId","patientMrn","patientName"]' \
  "$(rq "select payload->'payload' from outbox_events where event_type='body_finding.recorded' and aggregate_id='$V1' limit 1" | jq -c 'keys')"
check "  history: on the patient's timeline (3 in the second visit, 1 removal)" "3|1|$P1" \
  "$(wait_for 3 notification_db "select count(*) from action_history where entity_id='$V2' and summary_key='bodyFinding.recorded'")|$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='bodyFinding.removed'")|$(hq "select distinct patient_id from action_history where entity_id='$V2' and summary_key='bodyFinding.recorded'")"
check "  history text never names the place" 0 "$(hq "select count(*) from action_history where entity_id in ('$V1','$V2') and (summary ilike '%knee%' or summary ilike '%shoulder%' or summary ilike '%pain%')")"

echo "Cleanup"
cleanup
check "test rows removed (marks go with the visits)" "0|0" \
  "$(rq "select count(*) from encounters where patient_name like '% Zt%'")|$(rq "select count(*) from body_findings where patient_id='$P1'")"
rm -rf $D
echo
echo "PASS $PASS  FAIL $FAIL"
[ $FAIL -eq 0 ]
