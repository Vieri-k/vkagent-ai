# vkagent-ai v1.6.0 — `/model` selalu mengikuti daftar model aktif di web

Laporan Pak Vieri: model sudah dinonaktifkan di web VK Agent 2.0, tapi `/model` di CLI
masih menampilkan semuanya.

## Penyebab

`/model` (mode TUI `src/repl.mjs` ~baris 350 dan mode baris-per-baris ~baris 630) mencetak
`cfg.models` dari `~/.vkagent-ai/config.json` — salinan hasil sinkron terakhir. Daftar itu
hanya diperbarui saat `vkagent-ai login` atau `config sync` / `/model refresh`, jadi centang
aktif/non-aktif di panel web tidak pernah terbaca oleh `/model`.

Server sendiri sudah benar: `GET /api/cli/config` (situs akun) memanggil
`http://127.0.0.1:3100/api/vkagent/config`, yang hanya mengembalikan model yang ada di
`activeIds` (dicek langsung: `activeIds: ["vkmy5t3ze29j1u"]` → 1 model `op/gpt-6-luna`).

## Perubahan

- Helper baru `refreshActiveModels(cfg, { timeoutMs })` di `src/repl.mjs`: ambil
  `GET {siteUrl}/api/cli/config` (timeout 4 detik), simpan `baseUrl`/`cred`/`models[]`/`model`
  ke config, dan perbarui objek `cfg` di tempat. Model aktif mengikuti `model` dari web; kalau
  tidak ada di daftar, pakai model lama bila masih aktif, kalau tidak model pertama.
- `/model` tanpa argumen di **kedua** mode (TUI dan baris-per-baris) memanggil helper itu dulu
  sebelum mencetak daftar, lalu menambah baris keterangan:
  `N model aktif (sinkron dari web)` atau, bila gagal,
  `daftar tersimpan — gagal sinkron dari web: <alasan>` (daftar cache tidak dihapus).
- `/model refresh` dan `vkagent-ai config sync` tetap ada seperti sebelumnya.
- Teks bantuan `/model` di REPL dan menu slash TUI diperbarui.
- Versi 1.6.0 di `package.json`, `bin/vkagent-ai.mjs`, user-agent `web_fetch`.

## Uji

- `node test/models.mjs` — 6 uji baru, lulus semua: cache 3 model → web 1 aktif → `/model`
  tinggal 1 model (`op/gpt-6-luna`), tersimpan ke `config.json`, berubah lagi saat web
  mengaktifkan 2 model, error web 404 & token 401 tidak menghapus daftar cache.
- `npm test` semua lulus: `test/run.mjs`, `test/login.mjs` (14), `test/update.mjs` (6),
  `test/tui.mjs` (35), `test/models.mjs` (6).
- Uji E2E paket terpasang (`npm i vkagent-ai-1.6.0.tgz` ke prefix sementara, config berisi
  3 model lama, situs tiruan hanya mengembalikan 1 model aktif):
  `printf '/model\n/exit\n' | vkagent-ai repl` → `model: op/gpt-6-luna` +
  `1 model aktif (sinkron dari web)`.

## Rilis

- `vkagent-ai-1.6.0.tgz` (69.156 byte, sha256
  `c22a72868e7da9ee0012d06570d3994b5849e8e9dd46a54d0208170379753eca`) disalin ke
  `/home/freepi/vkagent-ai/data/cli/` dan `workspace/developer/vkagent-site/data/cli/`.
- `data/cli-release.json` di dua lokasi dinaikkan ke 1.6.0 (sekaligus membawa 1.4.0 dan 1.5.0
  yang belum terbit). Cek: `GET /api/cli/latest` → 1.6.0, `GET /cli/vkagent-ai-1.6.0.tgz` → 200.
- `public/docs.html` bagian "Model dari web" ditambah catatan perilaku `/model` sejak v1.6.0.

## Cara pakai di mesin user

Setelah auto-update (atau `npm i -g` ulang), buka `/model` di REPL — daftar langsung mengikuti
centang aktif di web. `vkagent-ai update` / restart CLI cukup, tidak perlu `config sync` manual.
