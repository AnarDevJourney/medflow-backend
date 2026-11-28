#!/bin/bash
# End-to-end checks of lab orders (phase 8.4) through the gateway.
# Test catalogue with parameters + reference ranges; ordering (own doctor,
# open visit, several tests at once, unknown / switched-off / duplicate
# test); cancel (ordering doctor, ORDERED, open visit only); the nurses'
# queue (department filter, URGENT first, columns); collect; results
# (every parameter, rounding, LOW / HIGH flags with ranges kept, isAbnormal
# default and override, text-only test); results after the visit closed;
# billing codes on encounter.closed; events, history without values,
# notifications (department nurses, ordering doctor, urgency) and the live
# lab-queue:updated socket push.
# Needs the Docker stack: ./scripts/run-all.sh, then ./scripts/test-lab.sh
# Creates a test patient, appointments and a test nurse, and deletes them.
cd "$(dirname "${BASH_SOURCE[0]}")/.."
API=http://localhost:3000/api/v1
E=$API/encounters
L=$API/lab-orders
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
sq() { q staff_db "$1"; }
redis_flush_rl() { $DC exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
uuid() { cat /proc/sys/kernel/random/uuid; }
TAG=$(tr -dc 'a-z' </dev/urandom | head -c 6)
SUR="Zt${TAG}lb"
at() { date -u -d "TZ=\"Asia/Baku\" $1 $2" +%Y-%m-%dT%H:%M:%SZ; }
TODAY=$(TZ=Asia/Baku date +%F)
wait_for() { # wait_for <expected> <db> <sql>
  local v
  for _ in $(seq 1 40); do
    v=$(q "$2" "$3"); [ "$v" = "$1" ] && break; sleep 0.5
  done
  echo "$v"
}
start() { as $1 -X POST $E -H 'content-type: application/json' -d "{\"appointmentId\":\"$2\"}"; }
order() { as $1 -X POST $E/$2/lab-orders -H 'content-type: application/json' -d "$3"; }
collect() { as $1 -X PATCH $L/$2/collect; }
result() { as $1 -X PATCH $L/$2/result -H 'content-type: application/json' -d "$3"; }
cancel() { as $1 -X PATCH $L/$2/cancel; }
queue() { as $1 "$L/queue${2:+?departmentId=$2}"; }
oid() { rq "select id from lab_orders where encounter_id='$1' and test_code='$2' and status <> 'CANCELLED'"; } # oid <visit> <code>
NURSE_ID=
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
  [ -n "$NURSE_ID" ] && {
    sq "delete from staff_members where user_id='$NURSE_ID'" >/dev/null
    q auth_db "delete from outbox_events where aggregate_id='$NURSE_ID'" >/dev/null
    q auth_db "delete from users where id='$NURSE_ID'" >/dev/null
  }
  $DC exec -T redis sh -c "redis-cli --scan --pattern 'notify:staff:*' | xargs -r redis-cli del" >/dev/null
}

echo "Setup"
redis_flush_rl
cleanup
check "admin login" 200 "$(code -c $D/admin -X POST $API/auth/login \
  -H 'content-type: application/json' -d '{"email":"admin@medflow.az","password":"Admin12345"}')"
SECRET=$(grep '^JWT_ACCESS_SECRET=' .env | cut -d= -f2)
tok() { node scripts/lib/sign-token.mjs "$SECRET" "${2:-$(uuid)}" $1 600; }
DOC_ID=$(uuid); DOC=$(tok DOCTOR $DOC_ID); DOC2=$(tok DOCTOR)
NUR=$(tok NURSE); REC=$(tok RECEPTIONIST); ADM=$(tok ADMIN)
CARD=$(sq "select id from departments where code='CARD'")
NEURO=$(sq "select id from departments where code='NEURO'")
# A nurse of Cardiology (invited: staff-service lists invited staff too)
as_admin -X POST $API/users -H 'content-type: application/json' \
  -d "{\"email\":\"zt-nurse-$TAG@medflow.test\",\"firstName\":\"Gunel\",\"lastName\":\"$SUR\",\"role\":\"NURSE\",\"departmentId\":\"$CARD\"}" >/dev/null
NURSE_ID=$(j .id | tr -d '"')
check "test nurse invited into Cardiology" 1 "$(wait_for 1 staff_db "select count(*) from staff_members where user_id='$NURSE_ID'")"
CARD_NURSES=$(sq "select count(*) from staff_members where role='NURSE' and department_id='$CARD' and status <> 'DEACTIVATED'")
CNUR=$(tok NURSE $NURSE_ID)
as_admin -X POST $API/patients -H 'content-type: application/json' \
  -d "{\"firstName\":\"Rauf\",\"lastName\":\"$SUR\",\"dateOfBirth\":\"1970-01-20\",\"gender\":\"MALE\",\"phone\":\"+994 50 000 00 03\"}" >/dev/null
P1=$(j .id | tr -d '"'); MRN=$(j .mrn | tr -d '"')
ins() { # ins <HH:MM> [doctorId] [departmentId] → CHECKED_IN appointment id (today)
  aq "insert into appointments (patient_id, doctor_id, department_id, patient_name, patient_mrn, patient_phone, doctor_name, department_name, department_code, starts_at, ends_at, type, status, checked_in_at, created_by)
      values ('$P1', '${2:-$DOC_ID}', '${3:-$CARD}', 'Rauf $SUR', '$MRN', '+994 50 000 00 03', 'Zaur Testov', 'Cardiology', 'CARD',
              '$(at $TODAY $1)', '$(at $TODAY $1)'::timestamptz + interval '1 minute', 'CONSULTATION', 'CHECKED_IN', now(), '$DOC_ID') returning id" | head -1
}
A1=$(ins 00:21); A2=$(ins 00:22 "" "$NEURO")
start $DOC $A1 >/dev/null; V1=$(j .id | tr -d '"')
check "visit started, no lab orders yet" '[]' "$(j .labOrders)"
start $DOC $A2 >/dev/null; V2=$(j .id | tr -d '"')

echo "Test catalogue"
check "receptionist → 403" 403 "$(as $REC $API/lab-tests)"
check "admin → 403" 403 "$(as $ADM $API/lab-tests)"
check "nurse → 200" 200 "$(as $NUR $API/lab-tests)"
check "doctor → 10 tests, local names" '200|10|"Ümumi qan analizi"|"Общий анализ крови"' \
  "$(as $DOC $API/lab-tests)|$(j length)|$(j '.[] | select(.code == "CBC") | .nameAz')|$(j '.[] | select(.code == "CBC") | .nameRu')"
check "  CBC: 5 parameters with units and ranges" '5|"WBC"|"×10⁹/L"|4.5|11|1' \
  "$(j '.[] | select(.code == "CBC") | .parameters | length')|$(j '.[] | select(.code == "CBC") | .parameters[0].code')|$(j '.[] | select(.code == "CBC") | .parameters[0].unit')|$(j '.[] | select(.code == "CBC") | .parameters[0].refLow')|$(j '.[] | select(.code == "CBC") | .parameters[0].refHigh')|$(j '.[] | select(.code == "CBC") | .parameters[0].decimals')"
check "  one-sided range (HDL: low only, CRP: high only)" 'null|null' \
  "$(j '.[] | select(.code == "LIPID") | .parameters[] | select(.code == "HDL") | .refHigh')|$(j '.[] | select(.code == "CRP") | .parameters[0].refLow')"
check "  urinalysis is reported as text" '[]' "$(j '.[] | select(.code == "UA") | .parameters')"

echo "Ordering"
redis_flush_rl
node scripts/lib/socket-listen.mjs http://localhost:3000 "$CNUR" 12 > $D/sock 2>&1 &
SOCK=$!
sleep 1
check "nurse → 403" 403 "$(order $NUR $V1 '{"testCodes":["CBC"]}')"
check "another doctor → 403" 403 "$(order $DOC2 $V1 '{"testCodes":["CBC"]}')"
check "no tests → 400" 400 "$(order $DOC $V1 '{"testCodes":[]}')"
check "same code twice → 400" 400 "$(order $DOC $V1 '{"testCodes":["CBC","cbc"]}')"
check "bad priority → 400" 400 "$(order $DOC $V1 '{"testCodes":["CBC"],"priority":"ASAP"}')"
check "unknown test → 400 (field)" '400|"testCodes.1"' "$(order $DOC $V1 '{"testCodes":["CBC","XYZ"]}')|$(j .error.details.field)"
rq "update lab_test_types set is_active = false where code='TSH'" >/dev/null
check "switched-off test → 422 TEST_INACTIVE" '422|"TEST_INACTIVE"' "$(order $DOC $V1 '{"testCodes":["TSH"]}')|$(j .error.details.reason)"
rq "update lab_test_types set is_active = true where code='TSH'" >/dev/null
check "  nothing saved" 0 "$(rq "select count(*) from lab_orders where encounter_id='$V1'")"
check "CBC + GLU + UA (lower-case accepted) → 201, 3 orders" '201|3' \
  "$(order $DOC $V1 '{"testCodes":["cbc","GLU","UA"],"clinicalNotes":"  Fatigue, check anemia "}')|$(j '.labOrders | length')"
check "  ORDERED, ROUTINE, snapshots, notes trimmed" '"ORDERED"|"ROUTINE"|"Complete Blood Count"|"Ümumi qan analizi"|"Fatigue, check anemia"|"Zaur Testov"|[]' \
  "$(j '.labOrders[] | select(.testCode == "CBC") | .status')|$(j '.labOrders[] | select(.testCode == "CBC") | .priority')|$(j '.labOrders[] | select(.testCode == "CBC") | .testName')|$(j '.labOrders[] | select(.testCode == "CBC") | .testNameAz')|$(j '.labOrders[] | select(.testCode == "CBC") | .clinicalNotes')|$(j '.labOrders[] | select(.testCode == "CBC") | .orderedByName')|$(j '.labOrders[] | select(.testCode == "CBC") | .results')"
check "CRP URGENT → 201" '201|"URGENT"' "$(order $DOC $V1 '{"testCodes":["CRP"],"priority":"URGENT"}')|$(j '.labOrders[] | select(.testCode == "CRP") | .priority')"
check "the same test again → 409 (field)" '409|"testCodes.0"' "$(order $DOC $V1 '{"testCodes":["GLU"]}')|$(j .error.details.field)"
check "LIPID in the Neurology visit → 201" 201 "$(order $DOC $V2 '{"testCodes":["LIPID"]}')"
CBC=$(oid $V1 CBC); GLU=$(oid $V1 GLU); UA=$(oid $V1 UA); CRP=$(oid $V1 CRP); LIP=$(oid $V2 LIPID)

echo "Queue"
check "doctor → 403" 403 "$(queue $DOC)"
check "bad department → 400" 400 "$(queue $NUR not-a-uuid)"
check "Cardiology: 4 waiting, URGENT first" "200|4|\"$CRP\"|0|true" \
  "$(queue $NUR $CARD)|$(j '.ordered | length')|$(j '.ordered[0].id')|$(j '.collected | length')|$(j "[.ordered[].id] | index(\"$LIP\") == null")"
check "  Neurology has its own" "1|\"$LIP\"" "$(queue $NUR $NEURO >/dev/null; j '.ordered | length')|$(j '.ordered[0].id')"
check "  every department without a filter" true "$(queue $NUR >/dev/null; j "[.ordered[].id] | (index(\"$CBC\") != null and index(\"$LIP\") != null)")"
check "a nurse reads one order" '200|"CBC"' "$(as $NUR $L/$CBC)|$(j .testCode)"
check "receptionist cannot" 403 "$(as $REC $L/$CBC)"

echo "Cancel"
redis_flush_rl
check "nurse → 403" 403 "$(cancel $NUR $GLU)"
check "another doctor → 403" 403 "$(cancel $DOC2 $GLU)"
check "ordering doctor → 200 CANCELLED" '200|"CANCELLED"|true' "$(cancel $DOC $GLU)|$(j .status)|$(j '.cancelledAt != null')"
check "again → 409" '409|"INVALID_STATUS"' "$(cancel $DOC $GLU)|$(j .error.code)"
check "  gone from the queue" true "$(queue $NUR $CARD >/dev/null; j "[.ordered[].id] | index(\"$GLU\") == null")"
check "cancelled → can be ordered again" 201 "$(order $DOC $V1 '{"testCodes":["GLU"]}')"
GLU=$(oid $V1 GLU)

echo "Collect"
check "doctor → 403" 403 "$(collect $DOC $CBC)"
check "nurse → 200 SAMPLE_COLLECTED, by whom" "200|\"SAMPLE_COLLECTED\"|true" \
  "$(collect $CNUR $CBC)|$(j .status)|$(j '.sampleCollectedAt != null')"
check "  collector's name kept" true "$(j '.sampleCollectedByName != null')"
check "again → 409" 409 "$(collect $NUR $CBC)"
check "cancel after collection → 409" 409 "$(cancel $DOC $CBC)"
check "  queue: in the collected column" "1|\"$CBC\"" "$(queue $NUR $CARD >/dev/null; j '.collected | length')|$(j '.collected[0].id')"
check "result before collection → 409" 409 "$(result $NUR $GLU '{"values":[{"parameterCode":"GLU","value":5}]}')"

echo "Results"
redis_flush_rl
CBC_OK='{"parameterCode":"WBC","value":7.24},{"parameterCode":"RBC","value":4.8},{"parameterCode":"HGB","value":10.26},{"parameterCode":"HCT","value":38},{"parameterCode":"PLT","value":455}'
check "doctor → 403" 403 "$(result $DOC $CBC "{\"values\":[$CBC_OK]}")"
check "a value missing → 400 (the first one named)" '400|"RBC"' "$(result $NUR $CBC '{"values":[{"parameterCode":"WBC","value":7}]}')|$(j .error.details.parameterCode)"
check "unknown parameter → 400 (field)" '400|"values.5.parameterCode"' "$(result $NUR $CBC "{\"values\":[$CBC_OK,{\"parameterCode\":\"GLU\",\"value\":5}]}")|$(j .error.details.field)"
check "a parameter twice → 400" 400 "$(result $NUR $CBC "{\"values\":[$CBC_OK,{\"parameterCode\":\"WBC\",\"value\":5}]}")"
check "negative value → 400" 400 "$(result $NUR $CBC '{"values":[{"parameterCode":"WBC","value":-1}]}')"
check "isAbnormal as a string → 400" 400 "$(result $NUR $CBC "{\"values\":[$CBC_OK],\"isAbnormal\":\"no\"}")"
check "  still waiting" '"SAMPLE_COLLECTED"' "$(as $NUR $L/$CBC >/dev/null; j .status)"
check "CBC → 200 COMPLETED, abnormal by default (HGB low, PLT high)" '200|"COMPLETED"|true|5' \
  "$(result $CNUR $CBC "{\"values\":[$CBC_OK],\"resultSummary\":\" Mild anemia \"}")|$(j .status)|$(j .isAbnormal)|$(j '.results | length')"
check "  flags + rounding to the parameter's decimals" '7.2|null|10.3|"LOW"|455|"HIGH"' \
  "$(j '.results[0].value')|$(j '.results[0].flag')|$(j '.results[2].value')|$(j '.results[2].flag')|$(j '.results[4].value')|$(j '.results[4].flag')"
check "  range, unit and local names kept with the value" '12|17.5|"g/dL"|"Hemoqlobin"|"Mild anemia"' \
  "$(j '.results[2].refLow')|$(j '.results[2].refHigh')|$(j '.results[2].unit')|$(j '.results[2].nameAz')|$(j .resultSummary)"
check "  a panel has no single result value" "" "$(rq "select result_value from lab_orders where id='$CBC'")"
check "again → 409" 409 "$(result $NUR $CBC "{\"values\":[$CBC_OK]}")"
collect $NUR $CRP >/dev/null
check "CRP 12.04, nurse overrides isAbnormal=false" '200|false|"HIGH"|12' \
  "$(result $NUR $CRP '{"values":[{"parameterCode":"crp","value":12.04}],"isAbnormal":false}')|$(j .isAbnormal)|$(j '.results[0].flag')|$(j '.results[0].value')"
check "  single test keeps its value as text" '12.0' "$(rq "select result_value from lab_orders where id='$CRP'")"
collect $NUR $UA >/dev/null
check "urinalysis: values → 400" 400 "$(result $NUR $UA '{"values":[{"parameterCode":"X","value":1}],"resultSummary":"ok"}')"
check "urinalysis: no summary → 400 (field)" '400|"resultSummary"' "$(result $NUR $UA '{}')|$(j .error.details.field)"
check "urinalysis: text → 200, normal" '200|false|[]' "$(result $NUR $UA '{"resultSummary":"No abnormalities"}')|$(j .isAbnormal)|$(j .results)"
check "queue: done today, newest first" "3|\"$UA\"|0" "$(queue $NUR $CARD >/dev/null; j '.completedToday | length')|$(j '.completedToday[0].id')|$(j '.collected | length')"

echo "Visit page and closing"
redis_flush_rl
check "the visit lists every order with results" '200|5|5' \
  "$(as $DOC $E/$V1)|$(j '.labOrders | length')|$(j '.labOrders[] | select(.testCode == "CBC") | .results | length')"
as $DOC -X PATCH $E/$V1 -H 'content-type: application/json' -d '{"chiefComplaint":"Fatigue"}' >/dev/null
as $DOC -X POST $E/$V1/diagnoses -H 'content-type: application/json' -d '{"icd10Code":"D64.9"}' >/dev/null
check "close with GLU still ORDERED → 200" '200|"CLOSED"' "$(as $DOC -X PATCH $E/$V1/close)|$(j .status)"
check "  billing codes: every order not cancelled" '["CBC","UA","CRP","GLU"]' \
  "$(rq "select payload->'payload'->'labTestCodes' from outbox_events where aggregate_id='$V1' and event_type='encounter.closed'" | jq -c .)"
check "closed visit: new order → 409" 409 "$(order $DOC $V1 '{"testCodes":["ALT"]}')"
check "closed visit: cancel → 409 VISIT_CLOSED" '409|"VISIT_CLOSED"' "$(cancel $DOC $GLU)|$(j .error.details.reason)"
check "closed visit: the nurse still collects + enters the result" '200|200|"COMPLETED"' \
  "$(collect $NUR $GLU)|$(result $NUR $GLU '{"values":[{"parameterCode":"GLU","value":6.3}]}')|$(j .status)"

echo "Events, history, notifications"
check "outbox: created 5, collected 4, completed 4, cancelled 1" '5|4|4|1' \
  "$(rq "select count(*) from outbox_events where aggregate_id='$V1' and event_type='lab_order.created'")|$(rq "select count(*) from outbox_events where aggregate_id='$V1' and event_type='lab_order.sample_collected'")|$(rq "select count(*) from outbox_events where aggregate_id='$V1' and event_type='lab_order.completed'")|$(rq "select count(*) from outbox_events where aggregate_id='$V1' and event_type='lab_order.cancelled'")"
P=$(rq "select payload->'payload' from outbox_events where aggregate_id='$V1' and event_type='lab_order.completed' and payload->'payload'->>'labOrderId'='$CBC'")
check "  completed payload: abnormal flag, no values" 'true|"CBC"|false' \
  "$(echo "$P" | jq .isAbnormal)|$(echo "$P" | jq .testCode)|$(echo "$P" | jq 'tostring | test("anemia|\"value\"|results"; "i")')"
check "  history: created / collected / completed / cancelled" '5|4|4|1' \
  "$(wait_for 5 notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='labOrder.created'")|$(wait_for 4 notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='labOrder.sampleCollected'")|$(wait_for 4 notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='labOrder.completed'")|$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$V1' and summary_key='labOrder.cancelled'")"
check "  history text has no test or value" 0 "$(hq "select count(*) from action_history where entity_id='$V1' and summary_key like 'labOrder.%' and (summary ilike '%blood%' or summary ilike '%anemia%' or summary ilike '%CBC%')")"
check "notification: every Cardiology nurse per new order ($CARD_NURSES)" "$CARD_NURSES" \
  "$(wait_for "$CARD_NURSES" notification_db "select count(*) from notifications where type='LAB_ORDER_CREATED' and entity_id='$CBC'")"
check "  the test nurse got it, linked to the queue" "1|/lab-queue?open=$CBC|f" \
  "$(hq "select count(*) from notifications where recipient_id='$NURSE_ID' and entity_id='$CBC'")|$(hq "select link from notifications where recipient_id='$NURSE_ID' and entity_id='$CBC'")|$(hq "select is_urgent from notifications where recipient_id='$NURSE_ID' and entity_id='$CBC'")"
check "  URGENT order → urgent notification" t "$(hq "select is_urgent from notifications where recipient_id='$NURSE_ID' and entity_id='$CRP'")"
check "  Neurology order → not to Cardiology nurses" 0 "$(hq "select count(*) from notifications where recipient_id='$NURSE_ID' and entity_id='$LIP'")"
check "doctor: result ready, urgent only when abnormal" "t|f|/encounters/$V1" \
  "$(wait_for t notification_db "select is_urgent from notifications where recipient_id='$DOC_ID' and type='LAB_RESULT_READY' and entity_id='$CBC'")|$(wait_for f notification_db "select is_urgent from notifications where recipient_id='$DOC_ID' and type='LAB_RESULT_READY' and entity_id='$UA'")|$(hq "select link from notifications where recipient_id='$DOC_ID' and entity_id='$CBC' and type='LAB_RESULT_READY'")"
check "  nothing about the nurse's own collecting" 0 "$(hq "select count(*) from notifications where recipient_id='$NURSE_ID' and type='LAB_RESULT_READY'")"
wait $SOCK 2>/dev/null
check "socket: the nurse's queue was told live (lab-queue:updated)" true \
  "$(grep '"lab-queue:updated"' $D/sock | jq -s -c "[.[].data.departmentIds[]] | index(\"$CARD\") != null")"
check "socket: and got the order notification live" true \
  "$(grep '"notification"' $D/sock | jq -s -c "[.[] | select(.data.type == \"LAB_ORDER_CREATED\")] | length > 0")"

cleanup
rm -rf $D
echo
echo "PASS $PASS  FAIL $FAIL"
[ $FAIL -eq 0 ]
