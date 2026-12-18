#!/usr/bin/env bash
# Logical backup of the WMS database (public and auth schemas) in PostgreSQL custom format, with a checksum.
#
#   DATABASE_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres' scripts/backup.sh [folder]
#
# DATABASE_URL: Supabase → Project Settings → Database → Connection string (port 5432, direct or session pooler).
# Needs pg_dump 15 or newer. The dump contains password hashes (auth schema): keep it private and off-site.
# Supabase's own daily backups and point-in-time recovery are the first line of defence; this file is a copy you hold.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL (see wms/README.md, section Backups)}"
dir="${1:-backups}"
mkdir -p "$dir"
file="$dir/wms-$(date -u +%Y%m%dT%H%M%SZ).dump"

pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=auth --file="$file"
pg_restore --list "$file" > /dev/null # fails if the file is not a readable dump

if command -v sha256sum > /dev/null; then
  (cd "$dir" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256")
else
  (cd "$dir" && shasum -a 256 "$(basename "$file")" > "$(basename "$file").sha256")
fi
echo "backup written: $file"
echo "checksum:       $file.sha256"
