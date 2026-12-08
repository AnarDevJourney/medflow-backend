#!/bin/bash
# End-to-end checks of export-service through the gateway.
# Sync (small): CSV with UTF-8 BOM and the locale's separator, XLSX (zip),
# file name, X-Export-Rows equal to the list's meta.total for the same
# filters (WYSIWYG), the three scopes (all / page / selected), English
# headers and separator, every resource answers.
# Errors: permission (data.export + the resource's read), empty result,
# invalid filter (owning service's 400), unknown column, selected without ids.
# Job (big): 202 + PENDING → READY, the file in MinIO via a signed link
# through storage-proxy, EXPORT_READY notification, action history,
# cancel / retry rules.
# Needs the Docker stack: ./scripts/run-all.sh, then ./scripts/test-exports.sh
# The job part restarts export-service with EXPORT_SYNC_MAX_ROWS=10 and
# puts the default back at the end. Test exports are deleted afterwards
# (history rows stay: action_history is append-only).
cd "$(dirname "${BASH_SOURCE[0]}")/.."
API=http://localhost:3000/api/v1
E=$API/exports
D=$(mktemp -d)
DC="docker compose"
PASS=0; FAIL=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "  ✓ $1"; PASS=$((PASS+1)); else echo "  ✗ $1 (expected $2, got $3)"; FAIL=$((FAIL+1)); fi
}
q() { $DC exec -T postgres psql -U medflow -d "$1" -tAc "$2"; }
eq() { q export_db "$1"; }
uuid() { cat /proc/sys/kernel/random/uuid; }
redis_flush_rl() { $DC exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
SECRET=$(grep '^JWT_ACCESS_SECRET=' .env | cut -d= -f2)
tok() { node scripts/lib/sign-token.mjs "$SECRET" "${2:-$(uuid)}" $1 600; }
# post <token> <json> → status; body in $D/body, headers in $D/head
post() { curl -s -o $D/body -D $D/head -w '%{http_code}' -b "access_token=$1" -X POST $E -H 'content-type: application/json' -d "$2"; }
get() { curl -s -o $D/body -w '%{http_code}' -b "access_token=$1" "$2"; }
header() { grep -i "^$1:" $D/head | head -1 | cut -d' ' -f2- | tr -d '\r'; }
j() { jq -r "(.data // .) | $1" $D/body; }
err() { jq -r '.error.code + "|" + (.error.details | if type == "array" then .[0].field else .reason end // "")' $D/body; }
wait_healthy() {
  for _ in $(seq 1 60); do
    [ "$($DC ps export-service --format '{{.Health}}')" = healthy ] && return
    sleep 1
  done
}

ADMIN_ID=$(uuid)
ADM=$(tok ADMIN $ADMIN_ID); DOC=$(tok DOCTOR); REC=$(tok RECEPTIONIST)
cleanup() {
  eq "delete from export_jobs where user_id='$ADMIN_ID'" >/dev/null
  q notification_db "delete from notifications where recipient_id='$ADMIN_ID'" >/dev/null
}
restore() {
  if [ -n "$RESTARTED" ]; then
    $DC up -d export-service >/dev/null 2>&1
    wait_healthy
  fi
  cleanup
  rm -rf $D
}
trap restore EXIT

PCOLS='[{"key":"name","header":"Pasiyent"},{"key":"mrn","header":"Tibbi kart №"},{"key":"gender","header":"Cins","labels":{"MALE":"Kişi","FEMALE":"Qadın"}},{"key":"phone","header":"Telefon"},{"key":"dateOfBirth","header":"Doğum tarixi"},{"key":"createdAt","header":"Qeydiyyat"}]'
body() { # resource format locale scope query [extra json fields]
  echo "{\"resource\":\"$1\",\"format\":\"$2\",\"locale\":\"$3\",\"scope\":\"$4\",\"query\":$5,\"columns\":$PCOLS${6:+,$6}}"
}

echo "Setup"
redis_flush_rl
wait_healthy
check "limits for the dialog" "200|5000|100000|1000" \
  "$(get $ADM $E/limits)|$(j .syncMaxRows)|$(j .maxRows)|$(j .maxSelectedIds)"

echo "Sync CSV (WYSIWYG)"
get $ADM "$API/patients?isActive=true&limit=1" >/dev/null
TOTAL=$(j .meta.total)
S=$(post $ADM "$(body patients csv az all '{"isActive":true,"sort":"name:asc"}')")
check "200, sync mode" "200|sync" "$S|$(header x-export-mode)"
check "rows = the list's total for the same filters" "$TOTAL" "$(header x-export-rows)"
check "file name patients_YYYY-MM-DD_HHmm.csv" "1" \
  "$(header content-disposition | grep -cE "patients_[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.csv")"
check "UTF-8 BOM" "efbbbf" "$(head -c 3 $D/body | xxd -p)"
check "az header, ';' separator" "Pasiyent;Tibbi kart №;Cins;Telefon;Doğum tarixi;Qeydiyyat" \
  "$(head -1 $D/body | tail -c +4 | tr -d '\r')"
check "header + one line per row" "$((TOTAL + 1))" "$(grep -c '' $D/body)"
check "enum translated, phone not touched" "0|0" \
  "$(grep -cE ';(MALE|FEMALE);' $D/body)|$(grep -c ";'+994" $D/body)"
check "dates as dd.mm.yyyy" "1" "$(sed -n 2p $D/body | grep -cE ';[0-9]{2}\.[0-9]{2}\.[0-9]{4};')"
FIRST=$(sed -n 2p $D/body | cut -d';' -f1)
get $ADM "$API/patients?isActive=true&sort=name:asc&limit=1" >/dev/null
check "sort applied: first row = the list's first" "$(j '.items[0].firstName + " " + .items[0].lastName')" "$FIRST"

echo "Sync XLSX, English, scopes"
S=$(post $ADM "$(body patients xlsx az all '{}')")
check "xlsx: 200, zip, content type" "200|504b|application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" \
  "$S|$(head -c 2 $D/body | xxd -p)|$(header content-type)"
post $ADM "$(body patients csv en all '{"isActive":true}')" >/dev/null
check "en: ',' separator" "1" "$(head -1 $D/body | grep -c '^.\{0,3\}Pasiyent,Tibbi kart №,Cins')"
post $ADM "$(body patients csv az page '{"isActive":true,"sort":"name:asc"}' '"page":2,"limit":5')" >/dev/null
check "page scope: 5 rows" "5" "$(header x-export-rows)"
get $ADM "$API/patients?isActive=true&limit=2" >/dev/null
IDS=$(jq -c '[.data.items[].id]' $D/body)
post $ADM "$(body patients csv az selected '{"isActive":true}' "\"ids\":$IDS")" >/dev/null
check "selected scope: 2 rows" "2" "$(header x-export-rows)"
for R in appointments invoices prices staff history; do
  S=$(post $ADM "{\"resource\":\"$R\",\"format\":\"csv\",\"locale\":\"ru\",\"scope\":\"page\",\"page\":1,\"limit\":3,\"query\":{},\"columns\":[{\"key\":\"status\",\"header\":\"Статус\"}]}")
  [ $R = history ] && S=$(post $ADM "{\"resource\":\"history\",\"format\":\"csv\",\"locale\":\"ru\",\"scope\":\"page\",\"page\":1,\"limit\":3,\"query\":{},\"columns\":[{\"key\":\"eventType\",\"header\":\"Событие\"}]}")
  check "$R answers" "200" "$S"
done

echo "Errors"
check "doctor without data.export → 403" "403" "$(post $DOC "$(body patients csv az all '{}')")"
check "receptionist without data.export → 403" "403" "$(post $REC "$(body patients csv az all '{}')")"
S=$(post $ADM "$(body patients csv az all '{"search":"zzqqxxnomatch"}')")
check "nothing matches → 422 EXPORT_EMPTY" "422|BUSINESS_RULE|EXPORT_EMPTY" "$S|$(err)"
S=$(post $ADM "$(body patients csv az all '{"gender":"BOTH"}')")
check "invalid filter → 400 from the owning service" "400|VALIDATION_ERROR|gender" "$S|$(err)"
S=$(post $ADM '{"resource":"patients","format":"csv","locale":"az","scope":"all","query":{},"columns":[{"key":"salary","header":"X"}]}')
check "unknown column → 400" "400|VALIDATION_ERROR|columns.0.key" "$S|$(err)"
S=$(post $ADM "$(body patients csv az selected '{}')")
check "selected without ids → 400" "400" "$S"
S=$(post $ADM "$(body bananas csv az all '{}')")
check "unknown resource → 400" "400" "$S"

echo "Job (EXPORT_SYNC_MAX_ROWS=10)"
RESTARTED=1
EXPORT_SYNC_MAX_ROWS=10 $DC up -d export-service >/dev/null 2>&1
wait_healthy
S=$(post $ADM "$(body patients xlsx az all '{}')")
ID=$(j .id)
check "202, job mode, PENDING" "202|job|PENDING" "$S|$(header x-export-mode)|$(j .status)"
for _ in $(seq 1 60); do
  [ "$(eq "select status from export_jobs where id='$ID'")" = READY ] && break
  sleep 0.5
done
get $ADM $E/$ID >/dev/null
check "READY, every row, size known" "READY|$(eq "select total_rows from export_jobs where id='$ID'")|true" \
  "$(j .status)|$(j .processedRows)|$(j '.sizeBytes > 0')"
check "listed first in the user's exports" "$ID" "$(get $ADM "$E?limit=5" >/dev/null; j '.items[0].id')"
get $ADM $E/$ID/download >/dev/null
URL=$(j .url)
check "signed link through storage-proxy: 200, zip" "200|504b" \
  "$(curl -s -o $D/file -w '%{http_code}' "$URL")|$(head -c 2 $D/file | xxd -p)"
check "unsigned link refused" "403" "$(curl -s -o /dev/null -w '%{http_code}' "${URL%%\?*}")"
for _ in $(seq 1 40); do
  [ "$(q notification_db "select count(*) from notifications where recipient_id='$ADMIN_ID' and type='EXPORT_READY'")" -gt 0 ] && break
  sleep 0.5
done
check "EXPORT_READY notification with a link" "/exports?open=$ID" \
  "$(q notification_db "select link from notifications where recipient_id='$ADMIN_ID' and type='EXPORT_READY'")"
check "action history: export.completed" "1" \
  "$(q notification_db "select count(*) from action_history where summary_key='export.completed' and entity_id='$ID'")"
check "cancel a ready one → 409" "409" "$(curl -s -o /dev/null -w '%{http_code}' -b "access_token=$ADM" -X POST $E/$ID/cancel)"
check "retry a ready one → 409" "409" "$(curl -s -o /dev/null -w '%{http_code}' -b "access_token=$ADM" -X POST $E/$ID/retry)"
OTHER=$(tok ADMIN)
check "someone else's export → 404" "404" "$(get $OTHER $E/$ID)"

echo
echo "PASS $PASS  FAIL $FAIL"
[ $FAIL -eq 0 ]
