#!/usr/bin/env bash
# Runs migrations + SQL tests against a scratch database on a plain local Postgres.
# Usage: PGHOST=... PGPORT=... PGUSER=... bash supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=doorstep_test
dropdb --if-exists "$DB" && createdb "$DB"
export PGDATABASE="$DB"
psql -q -v ON_ERROR_STOP=1 -f tests/00_auth_stub.sql
for f in migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -f "$f"; done
psql -q -t -v ON_ERROR_STOP=1 -f tests/10_checkout_and_rls.sql | grep -E "PASSED"
