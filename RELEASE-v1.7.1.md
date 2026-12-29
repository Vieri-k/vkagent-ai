# vkagent-ai v1.7.1 — pilihan model `/model` tidak lagi dikembalikan ke default web

Laporan Pak Vieri: `vkagent-cli` sudah dipilih `deepseek-v4.1-flash` lewat `/model`, tapi saat
`/model` dibuka lagi yang bertanda `*` (dan "model aktif") kembali `op/gpt-6-luna`.

## Sebab

`refreshActiveModels()` menyusun ulang daftar model dari web (`GET /api/cli/config`) lalu memilih
model aktif dengan urutan **`res.model` (model aktif di panel web) lebih dulu**, baru `cfg.model`
(pilihan pengguna di CLI). Karena `/model` tanpa argumen selalu menarik ulang daftar dari web,
pilihan lokal tertimpa model default panel setiap kali daftar dibuka — pilihan memang tersimpan,
tapi tidak pernah terpakai.

## Perbaikan

- `src/repl.mjs`: fungsi baru `pickModelAfterSync(res, cfg)` — urutan pilihannya kini
  **pilihan lokal (`cfg.model`) → model aktif web (`res.model`) → model pertama**. Pilihan lokal
  dipertahankan selama model itu masih aktif (belum dicentang lepas) di panel Configuration →
  Model; kalau sudah dinonaktifkan, CLI ikut model aktif web.
- `baseUrl` dan `cred` ikut model yang terpilih (diambil dari entri model itu sendiri), bukan
  selalu dari `baseUrl`/`cred` default web — jadi ganti model tidak memakai kredensial salah.
- Dipakai bersama oleh tiga jalur: `/model` (TUI), `/model` (mode baris-per-baris), dan
  `/model refresh` — sebelumnya ketiganya punya logika pilih-model masing-masing.
- Versi `1.7.1` (`package.json`, `src/version.mjs`), rilis `data/cli-release.json` di situs akun
  dan `webapp/data/vkagent-cli-min-version.json` ikut 1.7.1 → CLI 1.7.0 diminta update
  (`vkagent-ai update`).

## Uji

- `node test/models.mjs` — 10 lulus, termasuk 2 uji baru:
  - pilihan lokal `deepseek-v4.1-flash` bertahan setelah `/model` sinkron ulang dari web
    (web: aktif `op/gpt-6-luna`, 2 model) — gagal di kode lama, lulus sesudah perbaikan;
  - kalau model pilihan lokal dinonaktifkan di web, CLI ikut model aktif web (`op/gpt-6-luna`)
    beserta `cred`-nya.
- `npm test` — seluruh suite lulus (run, login, update, tui, models).

## Rilis

- `vkagent-ai-1.7.1.tgz` (70.655 byte, sha256 `59efd4ee0246a4147be638da7706fd9b284d403f102f83da5576f810cf86a354`)
- Tersedia di `https://vkagent-ai.vieni.my.id/cli/vkagent-ai-1.7.1.tgz` (`/api/cli/latest` → 1.7.1)
- Pasang: `vkagent-ai update` (atau `npm i -g vkagent-ai@1.7.1`)
