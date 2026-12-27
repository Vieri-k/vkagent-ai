# vkagent-cli v1.2.4 — lanjutkan sesi mana pun setelah logout

Permintaan Pak Vieri: sesi harus tetap ada setelah logout dan bisa dilanjutkan lewat satu
perintah yang menyebut id sesinya.

- **Perintah baru**: `vkagent-cli --session <id> continue` — melanjutkan sesi dengan id itu
  dari `~/.vkagent-cli/sessions/`. Boleh id lengkap atau potongan awal yang unik
  (`--session 20261227-2217 continue`). Id salah -> exit 1, potongan ambigu -> exit 2,
  keduanya dengan pesan yang menyebut id apa yang cocok.
- Bentuk lain: `vkagent-cli --session <id>` (buka terminal di sesi itu),
  `vkagent-cli --session <id> run "<tugas>"` (sekali jalan dengan riwayat sesi itu),
  `vkagent-cli sessions resume <id>`.
- `vkagent-cli sessions list` menampilkan contoh perintah lanjutan di baris terakhir;
  `/session` di dalam TUI dan mode `--plain` juga menyebut perintah `continue` siap salin.
- `logout` mempertahankan sesi. Setelah login lagi: "Sesi tersimpan: N" + contoh perintah.
- Bug mode `--plain` yang menggantung saat stdin EOF (pipa/agen lain) diperbaiki.

Bukti uji: `npm test` hijau — `test/run.mjs` 16 blok (termasuk 3 assertion baru: continue
dengan potongan id, run dengan riwayat sesi yang sama, id salah & ambigu ditolak),
`test/login.mjs` 9, `test/update.mjs` 6, `test/tui.mjs` 26. Uji manual:
`vkagent-cli --session 20261227 continue < /dev/null` -> "Melanjutkan sesi 20261227-... (8 pesan)", exit 0.

Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.4.tgz`.
