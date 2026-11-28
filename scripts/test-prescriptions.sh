#!/bin/bash
# End-to-end checks of prescriptions (phase 8.3) through the gateway.
# Medication catalogue: search (name, brand, Russian, typos, folded
# letters), defaults, switched-off drugs, the doctor's frequent drugs.
# Prescriptions: own doctor + open visit only, validation, catalogue name
# and form kept, typed lines, the allergy check (DRUG allergies only; by
# name, by group, brand typed by hand, most severe first, nothing saved),
# acknowledging the warning (stored for audit), patient-service down → 503,
# cancel (once, own doctor), closed visit read-only, events + history
# without drug names.
# Needs the Docker stack: ./scripts/run-all.sh, then ./scripts/test-prescriptions.sh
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
as() { local t=$1; shift; code -b "access_token=$t" "$@"; } # as <token> <curl args>
j() { jq -c "(.data // .) | $1" $D/body; }
q() { $DC exec -T postgres psql -U medflow -d "$1" -tAc "$2"; }
aq() { q appointment_db "$1"; }
rq() { q record_db "$1"; }
hq() { q notification_db "$1"; }
redis_flush_rl() { $DC exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
uuid() { cat /proc/sys/kernel/random/uuid; }
TAG=$(tr -dc 'a-z' </dev/urandom | head -c 6)
SUR="Zt${TAG}rx" # patient-service test cleanups match 'Zt%'
at() { date -u -d "TZ=\"Asia/Baku\" $1 $2" +%Y-%m-%dT%H:%M:%SZ; }
TODAY=$(TZ=Asia/Baku date +%F)
wait_for() { # wait_for <expected> <db> <sql> → prints the last value
  local v
  for _ in $(seq 1 40); do
    v=$(q "$2" "$3"); [ "$v" = "$1" ] && break; sleep 0.5
  done
  echo "$v"
}
start() { as $1 -X POST $E -H 'content-type: application/json' -d "{\"appointmentId\":\"$2\"}"; }
rx() { as $1 -X POST $E/$2/prescriptions -H 'content-type: application/json' -d "$3"; }
rxc() { as $1 -X PATCH $E/$2/prescriptions/$3/cancel; }
med() { as $1 "$API/medications?search=$2"; }
mid() { rq "select id from medications where name='$1' and form='${2:-TABLET}'"; } # mid <name> [form]
line() { # line <medicationId> [extra json] → a prescription line
  echo "{\"medicationId\":\"$1\",\"dosage\":\"500 mg\",\"frequency\":\"3 times a day\",\"durationDays\":5${2:+,$2}}"
}
typed() { echo "{\"medicationName\":\"$1\",\"dosage\":\"1 g\",\"frequency\":\"2 times a day\",\"durationDays\":3}"; }
rxcount() { rq "select count(*) from prescriptions where encounter_id='$1'"; }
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
tok() { node scripts/lib/sign-token.mjs "$SECRET" "${2:-$(uuid)}" $1 600; } # tok <ROLE> [userId]
DOC_ID=$(uuid); DOC=$(tok DOCTOR $DOC_ID); DOC2=$(tok DOCTOR)
NUR=$(tok NURSE); REC=$(tok RECEPTIONIST); ADM=$(tok ADMIN)
CARD=$(q staff_db "select id from departments where code='CARD'")
as_admin -X POST $API/patients -H 'content-type: application/json' \
  -d "{\"firstName\":\"Leyla\",\"lastName\":\"$SUR\",\"dateOfBirth\":\"1979-06-12\",\"gender\":\"FEMALE\",\"phone\":\"+994 50 000 00 02\"}" >/dev/null
P1=$(j .id | tr -d '"'); MRN=$(j .mrn | tr -d '"')
check "test patient registered" true "$([ -n "$P1" ] && echo true)"
addA() { as $NUR -X POST $API/patients/$P1/allergies -H 'content-type: application/json' -d "$1"; }
check "allergies: penicillin (severe), aspirin (moderate), peanuts (food)" '201|201|201' \
  "$(addA '{"allergen":"Penicillin","category":"DRUG","severity":"SEVERE","reaction":"Anaphylaxis"}')|$(addA '{"allergen":"Aspirin","category":"DRUG","severity":"MODERATE","reaction":"Urticaria"}')|$(addA '{"allergen":"Paracetamol peanuts","category":"FOOD","severity":"SEVERE"}')"
ins() { # ins <HH:MM> <status> [doctorId] → appointment id (today, CARD)
  aq "insert into appointments (patient_id, doctor_id, department_id, patient_name, patient_mrn, patient_phone, doctor_name, department_name, department_code, starts_at, ends_at, type, status, checked_in_at, created_by)
      values ('$P1', '${3:-$DOC_ID}', '$CARD', 'Leyla $SUR', '$MRN', '+994 50 000 00 02', 'Zaur Testov', 'Cardiology', 'CARD',
              '$(at $TODAY $1)', '$(at $TODAY $1)'::timestamptz + interval '1 minute', 'CONSULTATION', '$2',
              case when '$2' <> 'SCHEDULED' then now() end, '$DOC_ID') returning id" | head -1
}
A1=$(ins 00:11 CHECKED_IN); A2=$(ins 00:12 CHECKED_IN)
start $DOC $A1 >/dev/null; V1=$(j .id | tr -d '"')
check "visit started, no prescriptions yet" '[]' "$(j .prescriptions)"
start $DOC $A2 >/dev/null; V2=$(j .id | tr -d '"')

echo "Medication catalogue"
redis_flush_rl
check "nurse → 403" 403 "$(med $NUR amox)"
check "admin → 403 (not a doctor)" 403 "$(med $ADM amox)"
check "receptionist → 403" 403 "$(med $REC amox)"
check "the catalogue is seeded" true "$([ "$(rq "select count(*) from medications")" -gt 150 ] && echo true)"
check "empty → nothing (the UI shows frequent drugs)" '200|0' "$(med $DOC '')|$(j length)"
check "name prefix first (amox → Amoxicillin)" '"Amoxicillin"' "$(med $DOC amox >/dev/null; j '.[0].name')"
check "brand (augmentin)" '"Amoxicillin + clavulanic acid"' "$(med $DOC augmentin >/dev/null; j '.[0].name')"
check "Azerbaijani name (parasetamol)" '"Paracetamol"' "$(med $DOC parasetamol >/dev/null; j '.[0].name')"
check "Russian name (амокс)" '"Amoxicillin"' "$(med $DOC '%D0%B0%D0%BC%D0%BE%D0%BA%D1%81' >/dev/null; j '.[0].name')"
check "Azerbaijani letters folded (İbuprofen)" '"Ibuprofen"' "$(med $DOC '%C4%B0buprofen' >/dev/null; j '.[0].name')"
check "a typo still finds it (amoxicilin)" true "$(med $DOC amoxicilin >/dev/null; j '[.[].name] | index("Amoxicillin") != null')"
check "every form of a drug (diclofenac: tablet, injection, gel)" '3' "$(med $DOC diclofenac >/dev/null; j '[.[] | select(.name == "Diclofenac")] | length')"
check "  names, class, groups, defaults" '"Amoksisillin"|"Амоксициллин"|"ANTIBIOTIC"|["PENICILLIN"]|"CAPSULE"|"500 mg"|"ORAL"|3|7' \
  "$(med $DOC amoxicillin >/dev/null; j '.[0].nameAz')|$(j '.[0].nameRu')|$(j '.[0].drugClass')|$(j '.[0].allergyGroups')|$(j '.[0].form')|$(j '.[0].defaultDosage')|$(j '.[0].defaultRoute')|$(j '.[0].defaultTimesPerDay')|$(j '.[0].defaultDurationDays')"
check "% is not a wildcard" '200|0' "$(med $DOC '%25%25')|$(j length)"
check "nothing similar → empty" '200|0' "$(med $DOC qqqqzzzz)|$(j length)"
check "frequent: none yet" '200|0' "$(as $DOC $API/medications/frequent)|$(j length)"

echo "Prescriptions — who and validation"
redis_flush_rl
PARA=$(mid Paracetamol); AMOX=$(mid Amoxicillin CAPSULE); IBU=$(mid Ibuprofen); CEF=$(mid Ceftriaxone INJECTION)
OK="{\"items\":[$(line $PARA)]}"
check "nurse → 403" 403 "$(rx $NUR $V1 "$OK")"
check "receptionist → 403" 403 "$(rx $REC $V1 "$OK")"
check "another doctor → 403" 403 "$(rx $DOC2 $V1 "$OK")"
check "unknown visit → 404" 404 "$(rx $DOC $(uuid) "$OK")"
check "no lines → 400" 400 "$(rx $DOC $V1 '{"items":[]}')"
check "21 lines → 400" 400 "$(rx $DOC $V1 "{\"items\":[$(for i in $(seq 1 21); do typed "Drug$i"; echo ,; done | paste -sd '' | sed 's/,$//')]}")"
check "duration 0 → 400 (field)" '400|"items.0.durationDays"' "$(rx $DOC $V1 "{\"items\":[$(line $PARA '"durationDays":0')]}" )|$(jq -c '.error.details[0].field' $D/body)"
check "duration 366 → 400" 400 "$(rx $DOC $V1 "{\"items\":[$(line $PARA '"durationDays":366')]}")"
check "no dosage → 400 (field)" '400|"items.0.dosage"' "$(rx $DOC $V1 "{\"items\":[{\"medicationId\":\"$PARA\",\"frequency\":\"x\",\"durationDays\":3}]}")|$(jq -c '.error.details[0].field' $D/body)"
check "neither a catalogue drug nor a name → 400" 400 "$(rx $DOC $V1 '{"items":[{"dosage":"1 g","frequency":"x","durationDays":3}]}')"
check "bad route → 400" 400 "$(rx $DOC $V1 "{\"items\":[$(line $PARA '"route":"MOUTH"')]}")"
check "acknowledge as a string → 400" 400 "$(rx $DOC $V1 "{\"items\":[$(line $PARA)],\"acknowledgeAllergyWarning\":\"true\"}")"
check "unknown medication → 400 (field)" '400|"items.0.medicationId"' "$(rx $DOC $V1 "{\"items\":[$(line $(uuid))]}")|$(j .error.details.field)"
check "the same drug twice → 400 (field)" '400|"items.1.medicationName"' "$(rx $DOC $V1 "{\"items\":[$(line $PARA),$(line $PARA)]}")|$(j .error.details.field)"
check "the same typed drug twice (any case) → 400" 400 "$(rx $DOC $V1 "{\"items\":[$(typed 'Vitamin C'),$(typed 'vitamin  c')]}")"
check "  nothing saved" 0 "$(rxcount $V1)"

echo "Prescriptions — saving"
redis_flush_rl
check "catalogue + typed line → 201" '201|1|2' \
  "$(rx $DOC $V1 "{\"items\":[$(line $PARA '"medicationName":"ignored","form":"SYRUP","instructions":"  after meals "'),$(typed 'Vitamin C 500')],\"notes\":\" Drink water \"}")|$(j '.prescriptions | length')|$(j '.prescriptions[0].items | length')"
RX1=$(j '.prescriptions[0].id' | tr -d '"')
check "  catalogue name + form kept, local names" '"Paracetamol"|"TABLET"|"Parasetamol"|"ANALGESIC"|"after meals"' \
  "$(j '.prescriptions[0].items[0].medicationName')|$(j '.prescriptions[0].items[0].form')|$(j '.prescriptions[0].items[0].medicationNameAz')|$(j '.prescriptions[0].items[0].drugClass')|$(j '.prescriptions[0].items[0].instructions')"
check "  typed line: no catalogue drug, ORAL" 'null|"Vitamin C 500"|"ORAL"|null' \
  "$(j '.prescriptions[0].items[1].medicationId')|$(j '.prescriptions[0].items[1].medicationName')|$(j '.prescriptions[0].items[1].route')|$(j '.prescriptions[0].items[1].form')"
check "  ACTIVE, notes trimmed, no warning, doctor" '"ACTIVE"|"Drink water"|false|"Zaur Testov"' \
  "$(j '.prescriptions[0].status')|$(j '.prescriptions[0].notes')|$(j '.prescriptions[0].allergyWarningAcknowledged')|$(j '.prescriptions[0].doctorName')"
check "  a FOOD allergy is not checked (\"Paracetamol peanuts\")" 1 "$(rxcount $V1)"
check "route defaults to the catalogue's (ceftriaxone → IM)" '201|"IM"' "$(rx $DOC $V1 "{\"items\":[$(line $CEF)]}")|$(j '.prescriptions[0].items[0].route')"
RX2=$(j '.prescriptions[0].id' | tr -d '"')
check "  newest first" "\"$RX2\"|\"$RX1\"" "$(j '.prescriptions[0].id')|$(j '.prescriptions[1].id')"
check "acknowledge on a safe prescription → stored false" '201|false' \
  "$(rx $DOC $V1 "{\"items\":[$(typed 'Omeprazole 20')],\"acknowledgeAllergyWarning\":true}")|$(j '.prescriptions[0].allergyWarningAcknowledged')"

echo "Allergy check"
redis_flush_rl
N=$(rxcount $V1)
check "amoxicillin vs penicillin → 422 ALLERGY_WARNING (group)" '422|"ALLERGY_WARNING"|"Amoxicillin"|"Penicillin"|"SEVERE"|"Anaphylaxis"|"GROUP"|"PENICILLIN"' \
  "$(rx $DOC $V1 "{\"items\":[$(line $AMOX)]}")|$(j .error.code)|$(j '.error.details.matches[0].medication')|$(j '.error.details.matches[0].allergen')|$(j '.error.details.matches[0].severity')|$(j '.error.details.matches[0].reaction')|$(j '.error.details.matches[0].reason')|$(j '.error.details.matches[0].group')"
check "  nothing saved" "$N" "$(rxcount $V1)"
check "benzylpenicillin → by name" '422|"NAME"' "$(rx $DOC $V1 "{\"items\":[$(line $(mid 'Benzathine benzylpenicillin' INJECTION))]}")|$(j '.error.details.matches[0].reason')"
check "a brand typed by hand (Augmentin 1 g) → warned" '422|"Penicillin"' "$(rx $DOC $V1 "{\"items\":[$(typed 'Augmentin 1 g')]}")|$(j '.error.details.matches[0].allergen')"
check "ibuprofen vs aspirin → NSAID group" '422|"Aspirin"|"NSAID"|"MODERATE"' \
  "$(rx $DOC $V1 "{\"items\":[$(line $IBU)]}")|$(j '.error.details.matches[0].allergen')|$(j '.error.details.matches[0].group')|$(j '.error.details.matches[0].severity')"
check "two risky lines + a safe one → 2 matches, most severe first" '422|2|"Penicillin"|"Aspirin"' \
  "$(rx $DOC $V1 "{\"items\":[$(line $IBU),$(line $PARA),$(line $AMOX)]}")|$(j '.error.details.matches | length')|$(j '.error.details.matches[0].allergen')|$(j '.error.details.matches[1].allergen')"
check "acknowledge = false → still 422" 422 "$(rx $DOC $V1 "{\"items\":[$(line $AMOX)],\"acknowledgeAllergyWarning\":false}")"
check "  nothing saved" "$N" "$(rxcount $V1)"
check "the doctor confirms → 201, stored for audit" '201|true|"Amoxicillin"' \
  "$(rx $DOC $V1 "{\"items\":[$(line $AMOX)],\"acknowledgeAllergyWarning\":true}")|$(j '.prescriptions[0].allergyWarningAcknowledged')|$(j '.prescriptions[0].items[0].medicationName')"
RX4=$(j '.prescriptions[0].id' | tr -d '"')

echo "Patient service down"
$DC stop patient-service >/dev/null 2>&1
check "→ 503, never saved unchecked" "503|\"SERVICE_UNAVAILABLE\"|$((N + 1))" "$(rx $DOC $V1 "$OK")|$(j .error.code)|$(rxcount $V1)"
$DC start patient-service >/dev/null 2>&1
for _ in $(seq 1 60); do $DC ps patient-service --format '{{.Status}}' | grep -q '(healthy)' && break; sleep 1; done
redis_flush_rl
check "back up → 201" 201 "$(rx $DOC $V1 "$OK")"

echo "Switched-off medication"
rq "update medications set is_active = false where id='$IBU'" >/dev/null
check "hidden from search" false "$(med $DOC ibuprofen >/dev/null; j "[.[].id] | index(\"$IBU\") != null")"
check "prescribing it → 422 MEDICATION_INACTIVE" '422|"MEDICATION_INACTIVE"|"items.0.medicationId"' \
  "$(rx $DOC $V1 "{\"items\":[$(line $IBU)],\"acknowledgeAllergyWarning\":true}")|$(j .error.details.reason)|$(j .error.details.field)"
rq "update medications set is_active = true where id='$IBU'" >/dev/null

echo "Cancel"
redis_flush_rl
check "another doctor → 403" 403 "$(rxc $DOC2 $V1 $RX2)"
check "nurse → 403" 403 "$(rxc $NUR $V1 $RX2)"
check "cancel → 200, CANCELLED, still listed" '200|"CANCELLED"|true' \
  "$(rxc $DOC $V1 $RX2)|$(j ".prescriptions[] | select(.id == \"$RX2\") | .status")|$(j ".prescriptions[] | select(.id == \"$RX2\") | .cancelledAt != null")"
check "cancel again → 409" '409|"INVALID_STATUS"' "$(rxc $DOC $V1 $RX2)|$(j .error.code)"
check "prescription of another visit → 404" 404 "$(rxc $DOC $V2 $RX1)"
check "unknown prescription → 404" 404 "$(rxc $DOC $V1 $(uuid))"

echo "Frequent drugs"
check "most used first, cancelled ones not counted" '200|"Paracetamol"|2|false' \
  "$(as $DOC $API/medications/frequent)|$(j '.[0].name')|$(j '.[0].uses')|$(j "[.[].id] | index(\"$CEF\") != null")"
check "another doctor has none" '200|0' "$(as $DOC2 $API/medications/frequent)|$(j length)"

echo "Reading"
check "a nurse reads the visit with its prescriptions" '200|true' "$(as $NUR $E/$V1)|$(j '.prescriptions | length >= 5')"

echo "Events and history"
check "outbox: created + cancelled" "$((N + 2))|1" \
  "$(rq "select count(*) from outbox_events where aggregate_id='$V1' and event_type='prescription.created'")|$(rq "select count(*) from outbox_events where aggregate_id='$V1' and event_type='prescription.cancelled'")"
P=$(rq "select payload->'payload' from outbox_events where aggregate_id='$V1' and event_type='prescription.created' and payload->'payload'->>'prescriptionId'='$RX4'")
check "  payload: line count + override, no drug names" '1|true|false' \
  "$(echo "$P" | jq .itemCount)|$(echo "$P" | jq .allergyWarningAcknowledged)|$(echo "$P" | jq 'tostring | test("amoxi|penicil|paracet"; "i")')"
check "  history: created / with warning / cancelled" "$((N + 1))|1|1" \
  "$(wait_for $((N + 1)) notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='prescription.created'")|$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='prescription.createdWithWarning'")|$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='prescription.cancelled'")"
check "  on the patient's timeline, no drug names" "$P1|0" \
  "$(hq "select distinct patient_id from action_history where entity_id='$V1' and summary_key like 'prescription.%'")|$(hq "select count(*) from action_history where entity_id='$V1' and (summary ilike '%amoxi%' or summary ilike '%paracet%' or summary ilike '%penicil%')")"

echo "Closed visit"
redis_flush_rl
as $DOC -X PATCH $E/$V1 -H 'content-type: application/json' -d '{"chiefComplaint":"Sore throat"}' >/dev/null
as $DOC -X POST $E/$V1/diagnoses -H 'content-type: application/json' -d '{"icd10Code":"J02.9"}' >/dev/null
check "close → 200, prescriptions kept" '200|"CLOSED"|true' "$(as $DOC -X PATCH $E/$V1/close)|$(j .status)|$(j '.prescriptions | length >= 5')"
check "closed: write → 409" '409|"INVALID_STATUS"' "$(rx $DOC $V1 "$OK")|$(j .error.code)"
check "closed: cancel → 409" 409 "$(rxc $DOC $V1 $RX1)"

cleanup
rm -rf $D
echo
echo "PASS $PASS  FAIL $FAIL"
[ $FAIL -eq 0 ]
