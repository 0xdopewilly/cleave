#!/usr/bin/env bash
# Assembles what Vercel serves: the built site (dist/, with the circuit keys under
# zk/<hash>/), its headers and rewrites (vercel.json), and the file host function
# (api/file.ts) with the one dependency it needs.
#
#   npm run build && scripts/stage-deploy.sh <out-dir> && cd <out-dir> && vercel deploy --prod
#
# The Blob store token is a Vercel project setting (BLOB_READ_WRITE_TOKEN), never a file here.
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:?usage: stage-deploy.sh <out-dir>}"
[ -f "$HERE/dist/index.html" ] || { echo "Build first: npm run build" >&2; exit 1; }
mkdir -p "$OUT"
# Only ever clear an empty folder or an earlier stage (it has index.html), never anything else.
if [ -n "$(ls -A "$OUT" | grep -v '^.vercel$' || true)" ] && [ ! -f "$OUT/index.html" ]; then
  echo "$OUT is not empty and is not an earlier stage; refusing to clear it." >&2
  exit 1
fi
find "$OUT" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
cp -r "$HERE/dist/." "$OUT/"
cp "$HERE/vercel.json" "$OUT/"
mkdir -p "$OUT/api"
cp "$HERE/api/file.ts" "$OUT/api/"
# The function's one dependency, at the version ui/package.json pins.
BLOB="$(node -p "require('$HERE/package.json').dependencies['@vercel/blob']")"
cat > "$OUT/package.json" <<JSON
{
  "private": true,
  "type": "module",
  "dependencies": { "@vercel/blob": "$BLOB" }
}
JSON
printf '.env*\n' > "$OUT/.vercelignore"
echo "Staged in $OUT"
