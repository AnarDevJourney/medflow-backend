#!/bin/bash
# End-to-end checks of billing-service through the gateway.
# 9.1 price list: who may read / change, seed, filters, add (category from
# the code, duplicate, validation), change price / names / on-off (exact
# decimals, no-op without event, fallback codes stay on), events and
# action history with prices.
# 9.2 invoices from visits: encounter.closed → DRAFT invoice (number, visit
# line by type + department with fallbacks, lab lines without cancelled
# tests or switched-off prices, price snapshots, totals), a replayed event
# or a second event for the same visit never makes a second invoice,
# invoice.created → history (patient timeline) + accountants' notification,
# who may read an invoice.
# Needs the Docker stack: ./scripts/run-all.sh, then ./scripts/test-billing.sh
# Test services use codes starting with ZT- and are deleted at the end (history rows stay).
cd "$(dirname "${BASH_SOURCE[0]}")/.."
API=http://localhost:3000/api/v1
C=$API/service-catalog
D=$(mktemp -d)
DC="docker compose"
PASS=0; FAIL=0
check() {
  if [ "$2" = "$3" ]; then echo "  ✓ $1"; PASS=$((PASS+1)); else echo "  ✗ $1 (expected $2, got $3)"; FAIL=$((FAIL+1)); fi
}
code() { curl -s -o $D/body -w '%{http_code}' "$@"; }
as() { local t=$1; shift; code -b "access_token=$t" "$@"; }
j() { jq -c "(.data // .) | $1" $D/body; }
q() { $DC exec -T postgres psql -U medflow -d "$1" -tAc "$2"; }
bq() { q billing_db "$1"; }
hq() { q notification_db "$1"; }
redis_flush_rl() { $DC exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
uuid() { cat /proc/sys/kernel/random/uuid; }
wait_for() {
  local v
  for _ in $(seq 1 40); do v=$(q "$2" "$3"); [ "$v" = "$1" ] && break; sleep 0.5; done
  echo "$v"
}
add() { as $1 -X POST $C -H 'content-type: application/json' -d "$2"; }
upd() { as $1 -X PATCH "$C/$2" -H 'content-type: application/json' -d "$3"; }
TAG=$(tr -dc 'A-Z' </dev/urandom | head -c 5)
cleanup() {
  bq "delete from outbox_events where aggregate_id in (select id from invoices where patient_name like '% Zt%')" >/dev/null
  bq "delete from invoices where patient_name like '% Zt%'" >/dev/null
  hq "delete from notifications where type='INVOICE_CREATED' and params->>'name' like '% Zt%'" >/dev/null
  q record_db "delete from outbox_events where aggregate_id in (select id from encounters where patient_name like '% Zt%')" >/dev/null
  q record_db "delete from encounters where patient_name like '% Zt%'" >/dev/null
  q appointment_db "delete from appointments where patient_name like '% Zt%'" >/dev/null
  q patient_db "delete from outbox_events where aggregate_id in (select id from patients where last_name like 'Zt%')" >/dev/null
  q patient_db "delete from patients where last_name like 'Zt%'" >/dev/null
  bq "delete from outbox_events where payload->'payload'->>'code' like 'ZT-%' or payload->'payload'->>'code' like 'LAB-ZT%'" >/dev/null
  bq "delete from service_catalog where code like 'ZT-%' or code like 'LAB-ZT%' or code like 'CONSULT-ZT%'" >/dev/null
}

echo "Setup"
redis_flush_rl
cleanup
SECRET=$(grep '^JWT_ACCESS_SECRET=' .env | cut -d= -f2)
tok() { node scripts/lib/sign-token.mjs "$SECRET" "${2:-$(uuid)}" $1 600; }
ADM=$(tok ADMIN); ACC=$(tok ACCOUNTANT); DOC=$(tok DOCTOR); NUR=$(tok NURSE); REC=$(tok RECEPTIONIST)
PRICE0=$(bq "select price from service_catalog where code='LAB-CBC'")

echo "Price list — reading"
check "doctor → 403" 403 "$(as $DOC $C)"
check "nurse → 403" 403 "$(as $NUR $C)"
check "receptionist → 403" 403 "$(as $REC $C)"
check "admin → 200" 200 "$(as $ADM $C)"
check "accountant → seeded list, consultations first" '200|true|"CONSULTATION"|"OTHER"' \
  "$(as $ACC $C)|$(j 'length >= 23')|$(j '.[0].category')|$(j '.[-1].category')"
check "  an entry: exact price text, currency, names, fallback flag" '"12.00"|"AZN"|"Ümumi qan analizi"|"Общий анализ крови"|false|"LAB_TEST"' \
  "$(j '.[] | select(.code == "LAB-CBC") | .price')|$(j '.[] | select(.code == "LAB-CBC") | .currency')|$(j '.[] | select(.code == "LAB-CBC") | .nameAz')|$(j '.[] | select(.code == "LAB-CBC") | .nameRu')|$(j '.[] | select(.code == "LAB-CBC") | .isFallback')|$(j '.[] | select(.code == "LAB-CBC") | .category')"
check "  fallbacks marked" '["CHECKUP-DEFAULT","CONSULT-DEFAULT","FOLLOWUP-DEFAULT"]' "$(j '[.[] | select(.isFallback) | .code] | sort')"
check "  a consultation per department" true "$(j '[.[].code] | (index("CONSULT-CARD") != null and index("CONSULT-NEURO") != null and index("CONSULT-PED") != null)')"
check "filter by category" true "$(as $ACC "$C?category=LAB_TEST" >/dev/null; j '[.[].category] | unique == ["LAB_TEST"]')"
check "search over names in every language (qan)" true "$(as $ACC "$C?search=qan" >/dev/null; j '[.[].code] | index("LAB-CBC") != null')"
check "search by code" '"ECG"' "$(as $ACC "$C?search=ecg" >/dev/null; j '.[0].code')"
check "% is not a wildcard" '200|0' "$(as $ACC "$C?search=%25%25")|$(j length)"
check "bad category → 400" 400 "$(as $ACC "$C?category=DRUGS")"
check "bad status → 400" 400 "$(as $ACC "$C?status=gone")"

echo "Price list — adding"
redis_flush_rl
check "doctor → 403" 403 "$(add $DOC "{\"code\":\"ZT-$TAG\",\"name\":\"x\",\"price\":1}")"
check "bad code → 400" 400 "$(add $ACC '{"code":"ZT--X","name":"x","price":1}')"
check "no name → 400" 400 "$(add $ACC "{\"code\":\"ZT-$TAG\",\"price\":1}")"
check "negative price → 400" 400 "$(add $ACC "{\"code\":\"ZT-$TAG\",\"name\":\"x\",\"price\":-1}")"
check "3 decimals → 400" 400 "$(add $ACC "{\"code\":\"ZT-$TAG\",\"name\":\"x\",\"price\":1.005}")"
check "price as text → 400" 400 "$(add $ACC "{\"code\":\"ZT-$TAG\",\"name\":\"x\",\"price\":\"5\"}")"
check "unknown field (category is derived) → 400" 400 "$(add $ACC "{\"code\":\"ZT-$TAG\",\"name\":\"x\",\"price\":1,\"category\":\"LAB_TEST\"}")"
check "add (code upper-cased, names trimmed) → 201, OTHER" "201|\"ZT-$TAG\"|\"OTHER\"|\"45.50\"|\"Echo test\"|null|true" \
  "$(add $ACC "{\"code\":\" zt-${TAG,,} \",\"name\":\"  Echo test \",\"nameAz\":\"  \",\"price\":45.5}")|$(j .code)|$(j .category)|$(j .price)|$(j .name)|$(j .nameAz)|$(j .isActive)"
check "  who changed it" true "$(j '.updatedByName != null')"
check "same code again → 409 (field), price untouched" '409|"code"|45.50' \
  "$(add $ACC "{\"code\":\"ZT-$TAG\",\"name\":\"Other\",\"price\":99}")|$(j .error.details.field)|$(bq "select price from service_catalog where code='ZT-$TAG'")"
check "LAB- code → lab test" '201|"LAB_TEST"' "$(add $ADM "{\"code\":\"LAB-ZT$TAG\",\"name\":\"Test lab\",\"price\":7}")|$(j .category)"
check "CONSULT- code → consultation" '201|"CONSULTATION"' "$(add $ADM "{\"code\":\"CONSULT-ZT$TAG\",\"name\":\"Test consult\",\"price\":30}")|$(j .category)"

echo "Price list — changing"
redis_flush_rl
check "doctor → 403" 403 "$(upd $DOC ZT-$TAG '{"price":50}')"
check "unknown code → 404" 404 "$(upd $ACC ZT-NONE-$TAG '{"price":50}')"
check "bad code → 400" 400 "$(upd $ACC 'zt--x' '{"price":50}')"
check "code / category can't change → 400" 400 "$(upd $ACC ZT-$TAG '{"code":"ZT-OTHER"}')"
check "blank name → 400" 400 "$(upd $ACC ZT-$TAG '{"name":"  "}')"
check "null name → 400" 400 "$(upd $ACC ZT-$TAG '{"name":null}')"
check "price (lower-case code in the path) → 200" '200|"52.00"' "$(upd $ACC zt-${TAG,,} '{"price":52}')|$(j .price)"
check "same price again → no event" 2 "$(upd $ACC ZT-$TAG '{"price":52.0}' >/dev/null; bq "select count(*) from outbox_events where payload->'payload'->>'code'='ZT-$TAG'")"
check "names: az set, ru set, then cleared with null" '"Exo"|null' \
  "$(upd $ACC ZT-$TAG '{"nameAz":"Exo","nameRu":"Эхо"}' >/dev/null; upd $ACC ZT-$TAG '{"nameRu":null}' >/dev/null; j .nameAz)|$(j .nameRu)"
check "switch off → 200, filtered as inactive" '200|false|true' \
  "$(upd $ACC ZT-$TAG '{"isActive":false}')|$(j .isActive)|$(as $ACC "$C?status=inactive" >/dev/null; j "[.[].code] | index(\"ZT-$TAG\") != null")"
check "  not among the active ones" false "$(as $ACC "$C?status=active" >/dev/null; j "[.[].code] | index(\"ZT-$TAG\") != null")"
check "isActive as text → 400" 400 "$(upd $ACC ZT-$TAG '{"isActive":"true"}')"
check "a fallback can't be switched off → 422 FALLBACK_REQUIRED" '422|"FALLBACK_REQUIRED"' "$(upd $ADM CONSULT-DEFAULT '{"isActive":false}')|$(j .error.details.reason)"
check "  but its price changes" '200|"41.00"' "$(upd $ADM CONSULT-DEFAULT '{"price":41}')|$(j .price)"
upd $ADM CONSULT-DEFAULT '{"price":40}' >/dev/null

echo "Events and history"
check "outbox: created 1 + updated 4 (price, names ×2, off)" '1|4' \
  "$(bq "select count(*) from outbox_events where event_type='service_catalog.created' and payload->'payload'->>'code'='ZT-$TAG'")|$(bq "select count(*) from outbox_events where event_type='service_catalog.updated' and payload->'payload'->>'code'='ZT-$TAG'")"
P=$(bq "select payload->'payload' from outbox_events where event_type='service_catalog.updated' and payload->'payload'->>'code'='ZT-$TAG' and payload->'payload'->'changedFields' = '[\"price\"]'")
check "  price change payload: from → to" '"45.50"|"52.00"|"AZN"' "$(echo "$P" | jq .previousPrice)|$(echo "$P" | jq .price)|$(echo "$P" | jq .currency)"
check "  history: added / price changed / updated / switched off" '1|1|2|1' \
  "$(wait_for 1 notification_db "select count(*) from action_history where summary_key='service.created' and summary_params->>'code'='ZT-$TAG'")|$(wait_for 1 notification_db "select count(*) from action_history where summary_key='service.priceChanged' and summary_params->>'code'='ZT-$TAG'")|$(wait_for 2 notification_db "select count(*) from action_history where summary_key='service.updated' and summary_params->>'code'='ZT-$TAG'")|$(wait_for 1 notification_db "select count(*) from action_history where summary_key='service.deactivated' and summary_params->>'code'='ZT-$TAG'")"
check "  the summary names the prices, no patient" "1|" \
  "$(hq "select count(*) from action_history where summary_key='service.priceChanged' and summary_params->>'code'='ZT-$TAG' and summary like '%45.50 to 52.00 AZN%'")|$(hq "select patient_id from action_history where summary_params->>'code'='ZT-$TAG' limit 1")"
check "the seeded CBC price was not touched" "$PRICE0" "$(bq "select price from service_catalog where code='LAB-CBC'")"

echo "Invoices from visits (9.2)"
redis_flush_rl
code -c $D/admin -X POST $API/auth/login -H 'content-type: application/json' -d '{"email":"admin@medflow.az","password":"Admin12345"}' >/dev/null
DOC_ID=$(uuid); DOCT=$(tok DOCTOR $DOC_ID)
SUR="Zt$(tr -dc 'a-z' </dev/urandom | head -c 6)bl"
CARD=$(q staff_db "select id from departments where code='CARD'"); NEURO=$(q staff_db "select id from departments where code='NEURO'")
code -b $D/admin -X POST $API/patients -H 'content-type: application/json' \
  -d "{\"firstName\":\"Kamal\",\"lastName\":\"$SUR\",\"dateOfBirth\":\"1980-02-02\",\"gender\":\"MALE\",\"phone\":\"+994 50 000 00 05\",\"email\":\"kamal@mail.test\"}" >/dev/null
P1=$(j .id | tr -d '"'); MRN=$(j .mrn | tr -d '"')
at() { date -u -d "TZ=\"Asia/Baku\" $1 $2" +%Y-%m-%dT%H:%M:%SZ; }
TODAY=$(TZ=Asia/Baku date +%F)
ins() { # ins <HH:MM> <type> <deptId> <deptCode> → CHECKED_IN appointment
  q appointment_db "insert into appointments (patient_id, doctor_id, department_id, patient_name, patient_mrn, patient_phone, patient_email, doctor_name, department_name, department_code, starts_at, ends_at, type, status, checked_in_at, created_by)
    values ('$P1', '$DOC_ID', '$3', 'Kamal $SUR', '$MRN', '+994 50 000 00 05', 'kamal@mail.test', 'Zaur Testov', 'Dept $4', '$4',
            '$(at $TODAY $1)', '$(at $TODAY $1)'::timestamptz + interval '1 minute', '$2', 'CHECKED_IN', now(), '$DOC_ID') returning id" | head -1
}
E=$API/encounters
visit() { # visit <appointmentId> [labs json] [cancel code] → closed visit id
  as $DOCT -X POST $E -H 'content-type: application/json' -d "{\"appointmentId\":\"$1\"}" >/dev/null
  local v; v=$(j .id | tr -d '"')
  as $DOCT -X PATCH $E/$v -H 'content-type: application/json' -d '{"chiefComplaint":"Check"}' >/dev/null
  as $DOCT -X POST $E/$v/diagnoses -H 'content-type: application/json' -d '{"icd10Code":"I10"}' >/dev/null
  [ -n "$2" ] && as $DOCT -X POST $E/$v/lab-orders -H 'content-type: application/json' -d "{\"testCodes\":$2}" >/dev/null
  [ -n "$3" ] && as $DOCT -X PATCH $API/lab-orders/$(q record_db "select id from lab_orders where encounter_id='$v' and test_code='$3'")/cancel >/dev/null
  as $DOCT -X PATCH $E/$v/close >/dev/null
  echo "$v"
}
inv() { wait_for 1 billing_db "select count(*) from invoices where encounter_id='$1'" >/dev/null; bq "select id from invoices where encounter_id='$1'"; }
ACCOUNTANTS=$(q staff_db "select count(*) from staff_members where role='ACCOUNTANT' and status <> 'DEACTIVATED'")
bq "update service_catalog set is_active = false where code='LAB-TSH'" >/dev/null

# Cardiology consultation: CBC + TSH (no active price) + CRP (cancelled)
V1=$(visit $(ins 00:41 CONSULTATION $CARD CARD) '["CBC","TSH","CRP"]' CRP)
I1=$(inv $V1)
check "closing the visit drafts an invoice" true "$([ -n "$I1" ] && echo true)"
check "receptionist reads it" 200 "$(as $REC $API/invoices/$I1)"
check "admin reads it" 200 "$(as $ADM $API/invoices/$I1)"
check "doctor → 403" 403 "$(as $DOC $API/invoices/$I1)"
check "nurse → 403" 403 "$(as $NUR $API/invoices/$I1)"
check "unknown → 404" 404 "$(as $ACC $API/invoices/$(uuid))"
check "DRAFT, number INV-<year>-NNNNNN, snapshots" "200|\"DRAFT\"|true|\"Kamal $SUR\"|\"$MRN\"|\"kamal@mail.test\"|\"Zaur Testov\"|\"AZN\"" \
  "$(as $ACC $API/invoices/$I1)|$(j .status)|$(j ".invoiceNumber | test(\"^INV-$(TZ=Asia/Baku date +%Y)-[0-9]{6}$\")")|$(j .patientName)|$(j .patientMrn)|$(j .patientEmail)|$(j .doctorName)|$(j .currency)"
check "  lines: department consultation + CBC (TSH unpriced, CRP cancelled)" '["CONSULT-CARD","LAB-CBC"]|"60.00"|"12.00"' \
  "$(j '[.items[].serviceCode]')|$(j '.items[0].unitPrice')|$(j '.items[1].lineTotal')"
check "  totals: 72.00, nothing paid, balance 72.00" '"72.00"|"0.00"|"72.00"|"0.00"|"72.00"' \
  "$(j .subtotal)|$(j .discountAmount)|$(j .total)|$(j .paidAmount)|$(j .balance)"
check "  local names of the lines" '"Kardioloq konsultasiyası"|"CONSULTATION"' "$(j '.items[0].nameAz')|$(j '.items[0].category')"
bq "update service_catalog set price = 99 where code='LAB-CBC'" >/dev/null
check "a later price change never rewrites the invoice" '"12.00"' "$(as $ACC $API/invoices/$I1 >/dev/null; j '.items[1].unitPrice')"
bq "update service_catalog set price = 12 where code='LAB-CBC'" >/dev/null
bq "update service_catalog set is_active = true where code='LAB-TSH'" >/dev/null

# Follow-up → FOLLOWUP-DEFAULT; Neurology consultation without its own
# active price → CONSULT-DEFAULT
V2=$(visit $(ins 00:42 FOLLOW_UP $CARD CARD)); I2=$(inv $V2)
check "follow-up → FOLLOWUP-DEFAULT" '["FOLLOWUP-DEFAULT"]|"25.00"' "$(as $ACC $API/invoices/$I2 >/dev/null; j '[.items[].serviceCode]')|$(j .total)"
bq "update service_catalog set is_active = false where code='CONSULT-NEURO'" >/dev/null
V3=$(visit $(ins 00:43 CONSULTATION $NEURO NEURO)); I3=$(inv $V3)
check "department price switched off → CONSULT-DEFAULT" '["CONSULT-DEFAULT"]|"40.00"' "$(as $ACC $API/invoices/$I3 >/dev/null; j '[.items[].serviceCode]')|$(j .total)"
bq "update service_catalog set is_active = true where code='CONSULT-NEURO'" >/dev/null
check "  numbers go up" true "$([ "$(bq "select invoice_number from invoices where id='$I3'")" \> "$(bq "select invoice_number from invoices where id='$I1'")" ] && echo true)"

echo "Replays"
SEQ0=$(bq "select last_value from invoice_number_seq")
# the same event again (outbox re-publishes it) → processed_events skips it
q record_db "update outbox_events set published_at = null where aggregate_id='$V1' and event_type='encounter.closed'" >/dev/null
sleep 6
check "same event replayed → still one invoice, no number used" "1|$SEQ0" "$(bq "select count(*) from invoices where encounter_id='$V1'")|$(bq "select last_value from invoice_number_seq")"
# a second, different event for the same visit → the invoice table refuses it
q record_db "insert into outbox_events (topic, event_type, aggregate_type, aggregate_id, payload)
  select topic, event_type, aggregate_type, aggregate_id, jsonb_set(payload, '{eventId}', to_jsonb(gen_random_uuid()::text))
  from outbox_events where aggregate_id='$V1' and event_type='encounter.closed' limit 1" >/dev/null
sleep 6
check "another event for the same visit → still one invoice, no number used" "1|$SEQ0" "$(bq "select count(*) from invoices where encounter_id='$V1'")|$(bq "select last_value from invoice_number_seq")"

echo "Events, history, notifications"
check "outbox: invoice.created per invoice, no services in it" '1|"72.00"|2|f' \
  "$(bq "select count(*) from outbox_events where aggregate_id='$I1' and event_type='invoice.created'")|$(bq "select payload->'payload'->'total' from outbox_events where aggregate_id='$I1'")|$(bq "select payload->'payload'->'itemCount' from outbox_events where aggregate_id='$I1'")|$(bq "select payload::text ~* 'CBC|blood' from outbox_events where aggregate_id='$I1'")"
check "  history on the patient's timeline, by the system" "1|$P1|" \
  "$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$I1' and summary_key='invoice.created'")|$(hq "select patient_id from action_history where entity_id='$I1'")|$(hq "select actor_id from action_history where entity_id='$I1'")"
check "  every accountant is notified, linked to the invoice" "$ACCOUNTANTS|/invoices?open=$I1" \
  "$(wait_for "$ACCOUNTANTS" notification_db "select count(*) from notifications where type='INVOICE_CREATED' and entity_id='$I1'")|$(hq "select distinct link from notifications where entity_id='$I1'")"

cleanup
rm -rf $D
echo
echo "PASS $PASS  FAIL $FAIL"
[ $FAIL -eq 0 ]
