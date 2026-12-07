#!/bin/bash
# Whole demo database from scratch: wipe (keeps ICD-10 and the other
# catalogues) → staff → patients → appointments → medical history → body map →
# invoices → a live clinic day. Every account's password = SEED_ADMIN_PASSWORD
# in .env.
#
# Usage: ./scripts/seed-demo.sh          (asks before wiping)
#        ./scripts/seed-demo.sh --yes
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

./scripts/reset-demo.sh "${1:-}"
sleep 5 # consumers join their groups
echo "→ staff";        node scripts/seed-staff.mjs
sleep 3 # staff events reach the other services
echo "→ patients";     node scripts/seed-patients.mjs
echo "→ appointments"; node scripts/seed-appointments.mjs
echo "→ history";      node scripts/seed-records.mjs
echo "→ body map";     node scripts/seed-body-map.mjs
echo "→ invoices";     node scripts/seed-invoices.mjs
echo "→ today";        node scripts/seed-today.mjs
echo "✓ demo data ready"
