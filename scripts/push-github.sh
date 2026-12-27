#!/usr/bin/env bash
# Dorong repo vkagent-cli ke GitHub + buat Release v1.1.3 (lampirkan .tgz).
# Pemakaian: bash scripts/push-github.sh git@github.com:<owner>/vkagent-cli.git
# Butuh: git + (opsional) gh CLI yang sudah login untuk membuat Release otomatis.
set -euo pipefail

URL="${1:-}"
if [ -z "$URL" ]; then
  echo "Pemakaian: bash scripts/push-github.sh <url-repo-github>"; exit 1
fi

cd "$(dirname "$0")/.."
git remote remove origin 2>/dev/null || true
git remote add origin "$URL"
git push -u origin main
git push origin v1.1.3

if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  gh release create v1.1.3 vkagent-cli-1.1.2.tgz \
    --title "vkagent-cli v1.1.3" \
    --notes-file RELEASE-v1.1.3.md
else
  echo "gh CLI tidak ada / belum login."
  echo "Buat Release manual di GitHub: tag v1.1.3, judul 'vkagent-cli v1.1.3',"
  echo "lampirkan vkagent-cli-1.1.2.tgz, isi catatan dari RELEASE-v1.1.3.md."
fi
