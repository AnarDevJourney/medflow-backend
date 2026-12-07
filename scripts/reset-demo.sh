#!/bin/bash
# Wipes ALL business data of the Docker stack and starts it clean, ready for
# scripts/seed-demo.sh. Kept (reference data, slow to rebuild): icd10_codes,
# medications, lab_test_types, lab_test_parameters, service_catalog and the
# migration tables. The permission matrix goes back to its defaults
# (configurations-service re-seeds it on start). Redis and Mailpit are
# emptied too.
#
# Usage: ./scripts/reset-demo.sh            (asks for confirmation)
#        ./scripts/reset-demo.sh --yes
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

APPS=(api-gateway auth-service staff-service patient-service appointment-service
  medical-record-service billing-service file-service notification-history-service
  configurations-service)

if [ "${1:-}" != "--yes" ]; then
  read -rp "Delete ALL MedFlow data (except catalogues)? Type 'yes': " answer
  [ "$answer" = "yes" ] || { echo "Cancelled."; exit 1; }
fi

psql() { docker compose exec -T postgres psql -U medflow -v ON_ERROR_STOP=1 -q "$@"; }

# Every table of a DB except the kept ones, in one TRUNCATE … CASCADE
wipe() {
  local db=$1 keep=$2
  local tables
  tables=$(psql -d "$db" -tA -c "SELECT string_agg(format('%I', tablename), ', ')
    FROM pg_tables WHERE schemaname = 'public'
      AND tablename NOT IN ('typeorm_migrations' $keep)")
  if [ -n "$tables" ]; then
    psql -d "$db" -c "TRUNCATE $tables RESTART IDENTITY CASCADE;"
    echo "  $db: emptied"
  fi
}

echo "→ stopping the apps"
docker compose stop "${APPS[@]}" >/dev/null

echo "→ emptying the databases"
wipe auth_db ""
wipe staff_db ""
wipe patient_db ""
wipe appointment_db ""
wipe record_db ", 'icd10_codes', 'medications', 'lab_test_types', 'lab_test_parameters'"
wipe billing_db ", 'service_catalog'"
wipe file_db ""
wipe notification_db ""
wipe configurations_db ""
psql -d patient_db -c "ALTER SEQUENCE patient_mrn_seq RESTART WITH 1;"
psql -d billing_db -c "ALTER SEQUENCE invoice_number_seq RESTART WITH 1;"

echo "→ emptying Redis and Mailpit"
docker compose exec -T redis redis-cli FLUSHALL >/dev/null
curl -s -X DELETE http://localhost:8025/api/v1/messages >/dev/null || true

echo "→ starting the apps"
docker compose up -d "${APPS[@]}" >/dev/null
for _ in $(seq 1 90); do
  if curl -sf http://localhost:3000/api/v1/health >/dev/null; then
    echo "✓ stack healthy — data is empty (seed admin re-created by auth-service)"
    exit 0
  fi
  sleep 2
done
echo "✗ stack not healthy after 3 minutes — check: docker compose ps" >&2
exit 1
