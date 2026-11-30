#!/bin/bash
# End-to-end checks of file-service (phase 10: presigned POST uploads,
# presigned GET downloads, Nginx storage proxy).
# Upload: permission per category, type / name / size rules, owner checks
# (patient, lab order, own avatar), PENDING row + presigned POST pinned to
# key / Content-Type / exact size, the browser's POST through the proxy,
# complete (missing object, size / Content-Type / magic-byte check → FAILED
# and object removed), idempotent complete, only the uploader completes.
# Read: list by owner / patient filtered by category permission, metadata,
# download-url (attachment / inline, signature covers the headers), 302
# content link, only AVAILABLE and not deleted files.
# Proxy: no unsigned reads, no listing / PUT / DELETE, CORS only for the
# frontend origin, preflight. Delete: cancel a pending upload, soft delete
# (uploader or files.delete_any), events + action history. Jobs: abandoned
# uploads swept, objects of long-deleted files purged. Internal API, health.
# Needs the Docker stack: ./scripts/run-all.sh, then ./scripts/test-files.sh
cd "$(dirname "${BASH_SOURCE[0]}")/.."
API=http://localhost:3000/api/v1
F=$API/files
STORAGE=http://localhost:8090
FRONT=$(grep '^FRONTEND_URL=' .env | cut -d= -f2); FRONT=${FRONT:-http://localhost:5173}
D=$(mktemp -d)
DC="docker compose"
PASS=0; FAIL=0
check() {
  if [ "$2" = "$3" ]; then echo "  ✓ $1"; PASS=$((PASS+1)); else echo "  ✗ $1 (expected $2, got $3)"; FAIL=$((FAIL+1)); fi
}
code() { curl -s -o $D/body -w '%{http_code}' "$@"; }
as() { local t=$1; shift; code -b "access_token=$t" "$@"; }
j() { jq -c "(.data // .) | $1" $D/body; }
jr() { jq -r "(.data // .) | $1" $D/body; }
q() { $DC exec -T postgres psql -U medflow -d "$1" -tAc "$2"; }
fq() { q file_db "$1"; }
redis_flush_rl() { $DC exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
uuid() { cat /proc/sys/kernel/random/uuid; }
internal() { $DC exec -T file-service node -e "fetch('http://localhost:3007$2',{method:'$1',headers:{'x-internal-key':process.env.INTERNAL_API_KEY}}).then(async r=>console.log(r.status+' '+await r.text()))"; }
mc_stat() { $DC exec -T minio sh -c "mc alias set l http://localhost:9000 \"\$MINIO_ROOT_USER\" \"\$MINIO_ROOT_PASSWORD\" >/dev/null && mc stat l/medflow-files/$1 >/dev/null 2>&1 && echo yes || echo no"; }
wait_for() {
  local v
  for _ in $(seq 1 40); do v=$(q "$2" "$3"); [ "$v" = "$1" ] && break; sleep 0.5; done
  echo "$v"
}
# create <token> <json> → POST /files, body saved in $D/ticket
create() { as $1 -X POST $F -H 'content-type: application/json' -d "$2"; cp $D/body $D/ticket; }
# post_form <file> <mime> [extra curl args] → the browser's form POST to MinIO
post_form() {
  local args=() k
  for k in $(jq -r '.data.upload.fields | keys[]' $D/ticket); do
    args+=(--form-string "$k=$(jq -r --arg k "$k" '.data.upload.fields[$k]' $D/ticket)")
  done
  curl -s -o $D/minio -w '%{http_code}' -H "Origin: $FRONT" "${args[@]}" "${@:3}" \
    -F "file=@$1;type=$2" "$(jq -r '.data.upload.url' $D/ticket)"
}
doc_body() { # patientId name mime size [description]
  printf '{"category":"PATIENT_DOCUMENT","ownerId":"%s","fileName":"%s","mimeType":"%s","sizeBytes":%s%s}' \
    "$1" "$2" "$3" "$4" "${5:+,\"description\":\"$5\"}"
}
size() { stat -c %s "$1"; }

# Test files
printf '%%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%%%EOF\n' > $D/ok.pdf
python3 -c "
import zlib,struct,sys
def chunk(t,d): return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
raw=b''.join(b'\x00'+b'\x20\xa0\x90'*8 for _ in range(8))
sys.stdout.buffer.write(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',8,8,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))" > $D/ok.png
printf 'this is plain text pretending to be a pdf....\n' > $D/fake.pdf
head -c 3000 /dev/urandom > $D/other.bin

echo "Setup"
redis_flush_rl
SECRET=$(grep '^JWT_ACCESS_SECRET=' .env | cut -d= -f2)
tok() { node scripts/lib/sign-token.mjs "$SECRET" "$2" $1 900; }
REC_ID=$(uuid); REC2_ID=$(uuid); ADM_ID=$(uuid); ACC_ID=$(uuid); DOC_ID=$(uuid); NUR_ID=$(uuid)
IDS=("$REC_ID" "$REC2_ID" "$ADM_ID" "$ACC_ID" "$DOC_ID" "$NUR_ID")
REC=$(tok RECEPTIONIST $REC_ID); REC2=$(tok RECEPTIONIST $REC2_ID)
ADM=$(tok ADMIN $ADM_ID); ACC=$(tok ACCOUNTANT $ACC_ID); DOC=$(tok DOCTOR $DOC_ID)
NUR=$(tok NURSE $NUR_ID)
PATIENT=$(q patient_db "select id from patients where is_active order by created_at limit 1")
INACTIVE=$(q patient_db "select id from patients where not is_active limit 1")
ORDER=$(q record_db "select id from lab_orders where status <> 'CANCELLED' order by created_at desc limit 1")
ORDER_PATIENT=$(q record_db "select patient_id from lab_orders where id='$ORDER'")
CANCELLED=$(q record_db "select id from lab_orders where status = 'CANCELLED' limit 1")
echo "  patient $PATIENT, lab order $ORDER"
cleanup() {
  local list; list=$(printf "'%s'," "${IDS[@]}"); list=${list%,}
  for key in $(fq "select object_key from files where uploaded_by in ($list)"); do
    $DC exec -T minio sh -c "mc alias set l http://localhost:9000 \"\$MINIO_ROOT_USER\" \"\$MINIO_ROOT_PASSWORD\" >/dev/null; mc rm -q l/medflow-files/$key >/dev/null 2>&1"
  done
  fq "delete from outbox_events where aggregate_id in (select id from files where uploaded_by in ($list))" >/dev/null
  fq "delete from files where uploaded_by in ($list)" >/dev/null
}

echo "Health"
check "file-service health shows storage up" '"up"' "$($DC exec -T file-service wget -qO- http://localhost:3007/health | jq -c '(.data // .).info.storage.status')"
check "storage proxy /health" 200 "$(curl -s -o /dev/null -w '%{http_code}' $STORAGE/health)"

echo "Upload — who may"
check "no token → 401" 401 "$(code -X POST $F -H 'content-type: application/json' -d '{}')"
check "accountant → patient document 403 (files.upload)" 403 "$(create $ACC "$(doc_body $PATIENT a.pdf application/pdf 10)")"
check "receptionist → lab result 403 (files.lab_results)" '403|"Missing permission: files.lab_results"' \
  "$(create $REC "{\"category\":\"LAB_RESULT\",\"ownerId\":\"$ORDER\",\"fileName\":\"r.pdf\",\"mimeType\":\"application/pdf\",\"sizeBytes\":10}")|$(jq -c '.error.message' $D/body)"
check "someone else's avatar → 403" 403 "$(create $REC "{\"category\":\"AVATAR\",\"ownerId\":\"$(uuid)\",\"fileName\":\"me.png\",\"mimeType\":\"image/png\",\"sizeBytes\":10}")"

echo "Upload — rules"
check "type not allowed (text/plain) → 400 mimeType" '400|"mimeType"' "$(create $REC "$(doc_body $PATIENT a.txt text/plain 10)")|$(jq -c '.error.details[0].field' $D/body)"
check "extension does not match type → 400 fileName" '400|"fileName"' "$(create $REC "$(doc_body $PATIENT scan.png application/pdf 10)")|$(jq -c '.error.details[0].field' $D/body)"
check "over 20 MB → 400" 400 "$(create $REC "$(doc_body $PATIENT big.pdf application/pdf 20971521)")"
check "avatar over 2 MB → 400 sizeBytes + maxBytes" '400|"sizeBytes"|2097152' \
  "$(create $REC "{\"category\":\"AVATAR\",\"ownerId\":\"$REC_ID\",\"fileName\":\"me.png\",\"mimeType\":\"image/png\",\"sizeBytes\":3000000}")|$(jq -c '.error.details[0].field' $D/body)|$(jq -c '.error.details[0].maxBytes' $D/body)"
check "avatar as PDF → 400" 400 "$(create $REC "{\"category\":\"AVATAR\",\"ownerId\":\"$REC_ID\",\"fileName\":\"me.pdf\",\"mimeType\":\"application/pdf\",\"sizeBytes\":100}")"
check "size as a string → 400" 400 "$(create $REC "{\"category\":\"PATIENT_DOCUMENT\",\"ownerId\":\"$PATIENT\",\"fileName\":\"a.pdf\",\"mimeType\":\"application/pdf\",\"sizeBytes\":\"100\"}")"
check "unknown patient → 404" 404 "$(create $REC "$(doc_body $(uuid) a.pdf application/pdf 10)")"
[ -n "$INACTIVE" ] && check "deactivated patient → 422 PATIENT_INACTIVE" '422|"PATIENT_INACTIVE"' "$(create $REC "$(doc_body $INACTIVE a.pdf application/pdf 10)")|$(jq -c '.error.details.reason' $D/body)"
check "unknown lab order → 404" 404 "$(create $NUR "{\"category\":\"LAB_RESULT\",\"ownerId\":\"$(uuid)\",\"fileName\":\"r.pdf\",\"mimeType\":\"application/pdf\",\"sizeBytes\":10}")"
[ -n "$CANCELLED" ] && check "cancelled lab order → 422" '422|"LAB_ORDER_CANCELLED"' "$(create $NUR "{\"category\":\"LAB_RESULT\",\"ownerId\":\"$CANCELLED\",\"fileName\":\"r.pdf\",\"mimeType\":\"application/pdf\",\"sizeBytes\":10}")|$(jq -c '.error.details.reason' $D/body)"
check "nothing stored by refused requests" 0 "$(fq "select count(*) from files where uploaded_by in ('$REC_ID','$NUR_ID')")"

echo "Upload — the happy path (receptionist, patient document)"
check "create → 201 PENDING" '201|"PENDING"|"referral.pdf"|"Referral letter"' \
  "$(create $REC "$(doc_body $PATIENT 'referral.pdf' application/pdf $(size $D/ok.pdf) 'Referral letter')")|$(j '.file.status')|$(j '.file.originalName')|$(j '.file.description')"
DOC1=$(jq -r '.data.file.id' $D/ticket)
check "  presigned POST goes to the storage proxy, policy pins key / type" "\"$STORAGE/medflow-files\"|true|\"application/pdf\"" \
  "$(jq -c '.data.upload.url' $D/ticket)|$(jq -c '.data.upload.fields | has("policy") and has("x-amz-signature")' $D/ticket)|$(jq -c '.data.upload.fields["Content-Type"]' $D/ticket)"
KEY1=$(fq "select object_key from files where id='$DOC1'")
check "  object key: patients/<patient>/documents/yyyy/mm/<id>.pdf, no user file name" true \
  "$([[ "$KEY1" =~ ^patients/$PATIENT/documents/[0-9]{4}/[0-9]{2}/$DOC1\.pdf$ ]] && echo true || echo "$KEY1")"
check "  response never shows bucket / object key" 'false|false' "$(jq -c '.data.file | has("objectKey")' $D/ticket)|$(jq -c '.data.file | has("bucket")' $D/ticket)"
check "complete before the bytes arrive → 409 UPLOAD_MISSING" '409|"UPLOAD_MISSING"' "$(as $REC -X POST $F/$DOC1/complete)|$(jq -c '.error.details.reason' $D/body)"
check "pending file is not downloadable / listed" 404 "$(as $REC $F/$DOC1/download-url)"
check "POST with another file size → refused by MinIO" 400 "$(post_form $D/other.bin application/pdf)"
check "POST with another Content-Type → refused by the policy" 403 "$(
  args=(); for k in $(jq -r '.data.upload.fields | keys[]' $D/ticket); do v=$(jq -r --arg k "$k" '.data.upload.fields[$k]' $D/ticket); [ "$k" = "Content-Type" ] && v=text/html; args+=(--form-string "$k=$v"); done
  curl -s -o /dev/null -w '%{http_code}' "${args[@]}" -F "file=@$D/ok.pdf;type=text/html" $STORAGE/medflow-files)"
check "POST from another web page (Origin) → 403 at the proxy" 403 "$(post_form $D/ok.pdf application/pdf -H 'Origin: http://evil.example')"
check "browser POST through the proxy → 204, CORS for the frontend" "204|$FRONT" \
  "$(curl -s -D $D/h -o /dev/null -w '%{http_code}' -H "Origin: $FRONT" $(for k in $(jq -r '.data.upload.fields | keys[]' $D/ticket); do printf -- "--form-string %s=%s " "$k" "$(jq -r --arg k "$k" '.data.upload.fields[$k]' $D/ticket)"; done) -F "file=@$D/ok.pdf;type=application/pdf" $STORAGE/medflow-files)|$(grep -i '^access-control-allow-origin' $D/h | tr -d '\r' | awk '{print $2}')"
check "another user cannot complete it → 404" 404 "$(as $REC2 -X POST $F/$DOC1/complete)"
check "complete → 200 AVAILABLE, uploader, uploadedAt" '200|"AVAILABLE"|"Expiry Test"|true' \
  "$(as $REC -X POST $F/$DOC1/complete)|$(j '.status')|$(j '.uploadedByName')|$(j '.uploadedAt != null')"
check "complete again → 200 (idempotent), one event" '200|1' \
  "$(as $REC -X POST $F/$DOC1/complete)|$(fq "select count(*) from outbox_events where aggregate_id='$DOC1' and event_type='file.uploaded'")"
check "  event payload: patient snapshot, no file name / key" "\"$PATIENT\"|t|f|f" \
  "$(fq "select payload->'payload'->'patientId' from outbox_events where aggregate_id='$DOC1'")|$(fq "select payload->'payload' ? 'patientMrn' from outbox_events where aggregate_id='$DOC1'")|$(fq "select payload->'payload' ? 'originalName' from outbox_events where aggregate_id='$DOC1'")|$(fq "select payload::text like '%documents/%' from outbox_events where aggregate_id='$DOC1'")"

echo "Upload — content check"
check "fake PDF (text) → create 201" 201 "$(create $REC "$(doc_body $PATIENT 'lab.pdf' application/pdf $(size $D/fake.pdf))")"
FAKE=$(jq -r '.data.file.id' $D/ticket); FAKEKEY=$(fq "select object_key from files where id='$FAKE'")
check "  bytes accepted by MinIO (it trusts the form)" 204 "$(post_form $D/fake.pdf application/pdf)"
check "  complete → 422 TYPE_MISMATCH (magic bytes)" '422|"TYPE_MISMATCH"' "$(as $REC -X POST $F/$FAKE/complete)|$(jq -c '.error.details.reason' $D/body)"
check "  row FAILED, object removed, no event" "FAILED|TYPE_MISMATCH|no|0" \
  "$(fq "select status||'|'||failure_reason from files where id='$FAKE'")|$(mc_stat $FAKEKEY)|$(fq "select count(*) from outbox_events where aggregate_id='$FAKE'")"
check "  complete again → 409 INVALID_STATUS" 409 "$(as $REC -X POST $F/$FAKE/complete)"

echo "Read"
check "metadata → 200, canDelete for the uploader" '200|true' "$(as $REC $F/$DOC1)|$(j '.canDelete')"
check "  doctor reads it, canDelete false" '200|false' "$(as $DOC $F/$DOC1)|$(j '.canDelete')"
check "  accountant → 403" 403 "$(as $ACC $F/$DOC1)"
check "list by owner → the file, newest first" "200|\"$DOC1\"" "$(as $REC "$F?ownerType=PATIENT&ownerId=$PATIENT")|$(j '[.items[].id] | map(select(. == "'$DOC1'")) | .[0]')"
check "  failed / pending files are never listed" false "$(j "[.items[].id] | index(\"$FAKE\") != null")"
check "  search by description" true "$(as $REC "$F?patientId=$PATIENT&search=referral%20let" >/dev/null; j "[.items[].id] | index(\"$DOC1\") != null")"
check "  ownerId without ownerType → 400" 400 "$(as $REC "$F?ownerId=$PATIENT")"
check "  no owner and no patient → 400" 400 "$(as $REC $F)"
check "  avatar category in a patient list → 400" 400 "$(as $REC "$F?patientId=$PATIENT&category=AVATAR")"
check "  accountant lists → 403" 403 "$(as $ACC "$F?patientId=$PATIENT")"

echo "Download"
check "download-url → 200, storage proxy URL, 60 s" "200|true|\"referral.pdf\"" \
  "$(as $REC $F/$DOC1/download-url)|$(jr '.url' | grep -q "^$STORAGE/medflow-files/patients/" && echo true)|$(j '.fileName')"
URL=$(jr '.url')
check "  the URL expires in a minute" true "$(echo "$URL" | grep -q 'X-Amz-Expires=60' && echo true)"
check "  GET → 200, same bytes, attachment, nosniff, no-store" "200|same|attachment|nosniff|private, no-store" \
  "$(curl -s -D $D/h -o $D/got -w '%{http_code}' "$URL")|$(cmp -s $D/got $D/ok.pdf && echo same)|$(grep -i '^content-disposition' $D/h | tr -d '\r' | awk '{print $2}' | tr -d ';')|$(grep -i '^x-content-type-options' $D/h | tr -d '\r' | awk '{print $2}')|$(grep -i '^cache-control' $D/h | tr -d '\r' | cut -d' ' -f2-)"
check "  changing the disposition breaks the signature → 403" 403 "$(curl -s -o /dev/null -w '%{http_code}' "${URL/response-content-disposition=attachment/response-content-disposition=inline}")"
check "  inline variant for previews" inline "$(as $REC "$F/$DOC1/download-url?disposition=inline" >/dev/null; curl -s -D - -o /dev/null "$(jr '.url')" | grep -i '^content-disposition' | tr -d '\r' | awk '{print $2}' | tr -d ';')"
check "  fetch from the frontend origin gets CORS" "$FRONT" "$(curl -s -D - -o /dev/null -H "Origin: $FRONT" "$URL" | grep -i '^access-control-allow-origin' | tr -d '\r' | awk '{print $2}')"
check "  preflight from the frontend → 204" 204 "$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS -H "Origin: $FRONT" -H 'Access-Control-Request-Method: POST' $STORAGE/medflow-files)"
check "  same URL from another web page → 403" 403 "$(curl -s -o /dev/null -w '%{http_code}' -H 'Origin: http://evil.example' "$URL")"
check "content link → 302 to a presigned URL, no-store" "302|true" \
  "$(as $REC $F/$DOC1/content -D $D/h)|$(grep -i '^location' $D/h | grep -q "$STORAGE/medflow-files/" && echo true)"
check "  doctor → 200, accountant → 403" '200|403' "$(as $DOC $F/$DOC1/download-url)|$(as $ACC $F/$DOC1/download-url)"

echo "Storage proxy — nothing but signed reads and the upload form"
check "unsigned object GET → 403" 403 "$(curl -s -o /dev/null -w '%{http_code}' $STORAGE/medflow-files/$KEY1)"
check "bucket listing → 403" 403 "$(curl -s -o /dev/null -w '%{http_code}' "$STORAGE/medflow-files/?list-type=2")"
check "PUT → 403" 403 "$(curl -s -o /dev/null -w '%{http_code}' -X PUT --data x $STORAGE/medflow-files/x.pdf)"
check "DELETE with a GET signature → 403" 403 "$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$URL")"
check "anything else (console, root) → 404" '404|404' "$(curl -s -o /dev/null -w '%{http_code}' $STORAGE/)|$(curl -s -o /dev/null -w '%{http_code}' $STORAGE/minio/admin/v3/info)"
check "bucket has no anonymous access" private "$($DC exec -T minio sh -c 'mc alias set l http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null; mc anonymous get l/medflow-files' | grep -o '`[a-z]*`$' | tr -d '`')"

echo "Lab result (nurse) and avatar"
check "nurse → lab result for an order → 201, patient from the order" "201|\"$ORDER_PATIENT\"|\"LAB_ORDER\"" \
  "$(create $NUR "{\"category\":\"LAB_RESULT\",\"ownerId\":\"$ORDER\",\"fileName\":\"cbc.png\",\"mimeType\":\"image/png\",\"sizeBytes\":$(size $D/ok.png)}")|$(j '.file.patientId')|$(j '.file.ownerType')"
LAB1=$(jq -r '.data.file.id' $D/ticket)
check "  upload + complete → AVAILABLE" '204|200|"AVAILABLE"' "$(post_form $D/ok.png image/png)|$(as $NUR -X POST $F/$LAB1/complete)|$(j '.status')"
check "  key under lab-results/" true "$(fq "select object_key like 'patients/$ORDER_PATIENT/lab-results/%' from files where id='$LAB1'" | sed 's/t/true/')"
check "  receptionist: category LAB_RESULT → 403, patient list without it" "403|false" \
  "$(as $REC "$F?patientId=$ORDER_PATIENT&category=LAB_RESULT")|$(as $REC "$F?patientId=$ORDER_PATIENT" >/dev/null; j "[.items[].id] | index(\"$LAB1\") != null")"
check "  doctor's patient list includes it" true "$(as $DOC "$F?patientId=$ORDER_PATIENT" >/dev/null; j "[.items[].id] | index(\"$LAB1\") != null")"
check "  receptionist download → 403" 403 "$(as $REC $F/$LAB1/download-url)"
check "own avatar (any role) → AVATAR under avatars/<user>/" '201|204|200|true' \
  "$(create $REC "{\"category\":\"AVATAR\",\"ownerId\":\"$REC_ID\",\"fileName\":\"me.png\",\"mimeType\":\"image/png\",\"sizeBytes\":$(size $D/ok.png)}")|$(post_form $D/ok.png image/png)|$(as $REC -X POST $F/$(jq -r '.data.file.id' $D/ticket)/complete)|$(fq "select object_key like 'avatars/$REC_ID/%' and patient_id is null from files where id='$(jq -r '.data.file.id' $D/ticket)'" | sed 's/t/true/')"
AV=$(jq -r '.data.file.id' $D/ticket)
check "  an accountant sees avatars" 200 "$(as $ACC $F/$AV/download-url)"

echo "Delete"
check "cancel a pending upload → 204, row gone" '201|204|0' \
  "$(create $REC "$(doc_body $PATIENT 'x.pdf' application/pdf 100)")|$(as $REC -X DELETE $F/$(jq -r '.data.file.id' $D/ticket))|$(fq "select count(*) from files where id='$(jq -r '.data.file.id' $D/ticket)'")"
check "someone else's pending upload → 404" 404 "$(create $REC "$(doc_body $PATIENT 'y.pdf' application/pdf 100)" >/dev/null; as $REC2 -X DELETE $F/$(jq -r '.data.file.id' $D/ticket))"
PEND=$(jq -r '.data.file.id' $D/ticket)
check "another receptionist deletes the document → 403" 403 "$(as $REC2 -X DELETE $F/$DOC1)"
check "uploader deletes it → 204 (soft)" '204|true|true' \
  "$(as $REC -X DELETE $F/$DOC1)|$(fq "select deleted_at is not null and deleted_by='$REC_ID' from files where id='$DOC1'" | sed 's/t/true/')|$(mc_stat $KEY1 | sed 's/yes/true/')"
check "  then: metadata / download 404, not listed, delete again 404" "404|404|false|404" \
  "$(as $REC $F/$DOC1)|$(as $REC $F/$DOC1/download-url)|$(as $REC "$F?patientId=$PATIENT" >/dev/null; j "[.items[].id] | index(\"$DOC1\") != null")|$(as $REC -X DELETE $F/$DOC1)"
check "  file.deleted event" 1 "$(fq "select count(*) from outbox_events where aggregate_id='$DOC1' and event_type='file.deleted'")"
check "admin (files.delete_any) deletes the nurse's lab file → 204" 204 "$(as $ADM -X DELETE $F/$LAB1)"

echo "Action history"
check "file.uploaded in the patient's timeline" 1 "$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$DOC1' and event_type='file.uploaded' and patient_id='$PATIENT'")"
check "  summary without the file name" "false|true" \
  "$(q notification_db "select summary like '%referral%' from action_history where entity_id='$DOC1' and event_type='file.uploaded'" | sed 's/f/false/;s/t/true/')|$(q notification_db "select summary like '%uploaded a document for %' from action_history where entity_id='$DOC1' and event_type='file.uploaded'" | sed 's/t/true/;s/f/false/')"
check "file.deleted → history, key file.document.deleted" '"file.document.deleted"' "$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$DOC1' and event_type='file.deleted'" >/dev/null; q notification_db "select to_json(summary_key) from action_history where entity_id='$DOC1' and event_type='file.deleted'")"
check "avatar upload → file.avatar.uploaded" '"file.avatar.uploaded"' "$(wait_for 1 notification_db "select count(*) from action_history where entity_id='$AV'" >/dev/null; q notification_db "select to_json(summary_key) from action_history where entity_id='$AV'")"

echo "Internal API"
check "GET /internal/files/:id → usable false after delete" '200|false|true' \
  "$(internal GET /internal/files/$DOC1 | awk '{print $1}')|$(internal GET /internal/files/$DOC1 | cut -d' ' -f2- | jq -c '.data.usable')|$(internal GET /internal/files/$DOC1 | cut -d' ' -f2- | jq -c '.data.deleted')"
check "  avatar → usable true" true "$(internal GET /internal/files/$AV | cut -d' ' -f2- | jq -c '.data.usable')"
check "  unknown → 404" 404 "$(internal GET /internal/files/$(uuid) | awk '{print $1}')"
check "  list by owner" "\"$AV\"" "$(internal GET "/internal/files?ownerType=USER&ownerId=$REC_ID" | cut -d' ' -f2- | jq -c '.data[0].id')"
check "  not routed by the gateway" 404 "$(as $ADM $API/internal/files/$AV)"

echo "Jobs"
fq "update files set created_at = now() - interval '2 hours' where id='$PEND'" >/dev/null
fq "update files set created_at = now() - interval '2 days' where id='$FAKE'" >/dev/null
check "sweep: abandoned pending + old failed uploads removed" "2|0" \
  "$(internal POST /internal/jobs/sweep-uploads | cut -d' ' -f2- | jq -c '.data.removed')|$(fq "select count(*) from files where id in ('$PEND','$FAKE')")"
check "  available files untouched" 1 "$(fq "select count(*) from files where id='$AV'")"
fq "update files set deleted_at = now() - interval '31 days' where id='$DOC1'" >/dev/null
check "purge: object of a file deleted > 30 days ago removed, row kept" "1|no|true" \
  "$(internal POST /internal/jobs/purge-deleted | cut -d' ' -f2- | jq -c '.data.purged')|$(mc_stat $KEY1)|$(fq "select purged_at is not null from files where id='$DOC1'" | sed 's/t/true/')"
check "  recently deleted file keeps its object" yes "$(mc_stat $(fq "select object_key from files where id='$LAB1'"))"

echo "Cleanup"
cleanup
rm -rf $D
echo
echo "Passed: $PASS  Failed: $FAIL"
[ $FAIL -eq 0 ]
