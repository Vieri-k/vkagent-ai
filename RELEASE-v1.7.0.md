# vkagent-ai v1.7.0 — wajib update sebelum akses model

Permintaan Pak Vieri: kalau ada rilis baru, CLI yang sudah terpasang harus ikut diperbarui.
CLI versi lama tidak boleh bisa mengakses model yang terdaftar di web VK Agent 2.0.

## Perubahan

- **Situs akun (`/api/cli/config`)**: header `x-vkagent-version` dibandingkan dengan versi di
  `data/cli-release.json`. Kalau kosong/lebih rendah → HTTP 426 `cli_outdated` dengan pesan
  "Update tersedia — silakan perbarui vkagent-cli pada device Anda (terpasang vX, terbaru vY).
  Jalankan: vkagent-ai update".
- **Panel model web VK Agent 2.0 (`/api/vkagent/config`)**: pengecekan yang sama memakai versi
  minimum dari `webapp/data/vkagent-cli-min-version.json`; situs akun meneruskan header versi
  klien saat memanggilnya.
- **CLI**: `src/version.mjs` (versi resmi `CLI_VERSION`), semua request ke situs akun mengirim
  `x-vkagent-version`, dan `426` diterjemahkan jadi `code: cli_outdated` — `/model` menampilkan
  pesan update dan tidak mencetak daftar model.
- **Gerbang wajib-update** di `bin/vkagent-ai.mjs`: `repl`/`run`/`exec`/`continue` berhenti
  dengan pesan update (exit 1) selama versi CLI di bawah rilis terbaru. `autoUpdate: true`
  mencoba memasang otomatis (tanpa sudo). Uji/CI bisa memakai `VKAGENT_AI_NO_UPDATE_GATE=1`.

## Uji

- `node test/models.mjs` — 8 lulus (header versi terkirim, 426 menolak + pesan update + cache aman).
- `node test/update.mjs` — 7 lulus (perintah diblokir dengan pesan update saat versi tertinggal).
- `npm test` — semua suite lulus.

## Rilis

- `vkagent-ai-1.7.0.tgz` (70.363 byte, sha256
  `6a348172eabb35fc3708743637f1808ad5db4b799df19382d692145491844f44`) di
  `workspace/developer/vkagent-site/data/cli/` dan `/home/freepi/vkagent-ai/data/cli/`.
- `data/cli-release.json` di dua lokasi dinaikkan ke 1.7.0; `webapp/data/vkagent-cli-min-version.json`
  = 1.7.0.
