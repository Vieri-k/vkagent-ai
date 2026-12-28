# vkagent-cli v1.2.7 — "sesi tersimpan" hanya kalau benar-benar tersimpan

Bug dari Pak Vieri (28 Des 2026): keluar dari `vkagent-cli` mencetak
`Sesi 20261228-114803-r8ym tersimpan…` tetapi `--session … continue` menjawab "tidak ditemukan".

- Sebab: baris petunjuk dicetak di blok `finally` tanpa memeriksa hasil `saveSession`
  (sesi kosong tidak ditulis; kegagalan tulis ditelan `.catch(() => {})`).
- Kini: `persistSession()` di `src/repl.mjs` mengembalikan `{saved, reason, error}`;
  petunjuk "tersimpan" hanya muncul bila berkas sesi benar-benar ada.
  Sesi kosong → "Sesi <id> kosong (belum ada percakapan), jadi tidak disimpan."
  Gagal tulis → `GAGAL menyimpan sesi <id>: <sebab>`.
- `run`/`exec` juga melaporkan kegagalan simpan; pesan "tidak ditemukan" menjelaskan sebabnya.
- Uji: `npm test` hijau (TUI 32/32, +3 assertion baru); pty: `/exit` tanpa pesan tidak menulis
  berkas & tidak mengaku tersimpan; `run` + `--session <potongan> continue` berhasil (`4 pesan`).

Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.7.tgz`.
