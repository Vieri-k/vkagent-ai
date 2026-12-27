#!/usr/bin/env bash
# vkagent-cli — installer untuk server kosong (Linux).
# Pemakaian: bash install-server-kosong.sh [path-ke-vkagent-cli-<versi>.tgz]
# Cek Node >= 20, install paket global, lalu cetak langkah login + isi endpoint model.
set -euo pipefail

TGZ="${1:-$(ls ./vkagent-cli-*.tgz 2>/dev/null | sort -V | tail -1 || true)}"

say() { printf '%s\n' "$*"; }

if ! command -v node >/dev/null 2>&1; then
  say "GAGAL: Node.js belum ada. Pasang Node 22 dulu:"
  say "  sudo apt-get update && sudo apt-get install -y curl ca-certificates"
  say "  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs"
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  say "GAGAL: Node $(node -v) terlalu lama, butuh >= 20 (disarankan 22)."
  exit 1
fi

if [ -z "$TGZ" ] || [ ! -f "$TGZ" ]; then
  say "GAGAL: file paket .tgz tidak ditemukan."
  say "Bawa dari server build: scp <server-build>:/.../vkagent-cli-1.1.4.tgz ."
  exit 1
fi

if [ "$(id -u)" -eq 0 ]; then
  npm install -g "$TGZ"
else
  NPM_PREFIX="$(npm prefix -g)"
  if [ -w "$NPM_PREFIX" ]; then
    npm install -g "$TGZ"
  elif [ -d "$NPM_PREFIX/bin" ] && [ -w "$NPM_PREFIX/bin" ]; then
    npm install -g "$TGZ"
  else
    say "Paket akan dipasang dengan sudo (npm global di $NPM_PREFIX milik root)..."
    sudo npm install -g "$TGZ"
  fi
fi

say ""
say "OK: vkagent-cli $(vkagent-cli version) terpasang di $(command -v vkagent-cli)"
say ""
say "Langkah berikutnya (login wajib sebelum run/exec/repl):"
say "  1) vkagent-cli login   # site default https://vkagent-ai.vieni.my.id (tambah --site <url> untuk produksi)"
say "     lalu buka URL /device?code=... di browser dan klik Setujui."
say "     (baseUrl + daftar model otomatis diambil dari web VK Agent: Configuration > Model)"
say "  2) vkagent-cli config set workdir /srv/proyek"
say "     vkagent-cli config sync     # tarik ulang daftar model dari web kapan saja"
say "  3) vkagent-cli doctor --ping"
