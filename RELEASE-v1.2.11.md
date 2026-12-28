# vkagent-cli v1.2.11 — sesi dihapus saat terminal terbuka = terminal langsung terkunci

Laporan Pak Vieri: saat sedang di dalam terminal `vkagent`, sesinya dihapus dari web, tapi
terminal tetap terbuka dan masih bisa diakses. Maunya terminal langsung memberi keterangan
`session not found` / `session not valid, please relogin`.

Sebab: v1.2.10 hanya memeriksa sesi **sebelum giliran dikirim** (setelah Enter). Selama
terminal cuma menganggur di prompt, tidak ada pengecekan — jadi layar terminal tetap hidup
dan bisa dipakai sampai pengguna menekan Enter.

Perbaikan:

1. `src/repl.mjs` — `startSessionWatch()`: pemantau sesi berjalan selama TUI/REPL terbuka.
   Tiap 10 detik (bisa diubah lewat `VKAGENT_CLI_SESSION_WATCH_MS`, `0` = mati) token dicek
   ulang ke `GET /api/auth/me`. Begitu ditolak (perangkat dicabut/dihapus di web), langsung:
   - token lokal dihapus (`cliToken`, `cliTokenExpiresAt`, `account`, `cred`),
   - proses agent yang sedang jalan dibatalkan, prompt dikeluarkan dari TUI,
   - terminal menampilkan `Session not found / session not valid (…). Silakan login ulang:
     vkagent-cli login`, lalu keluar dengan exit 1 (tetap tercetak setelah layar TUI ditutup).
2. Sesi yang dihapus dari disk (`vkagent-cli sessions rm <id>`) saat sesi itu terbuka di
   terminal juga terdeteksi: muncul `Session not found — sesi <id> sudah dihapus`.
3. `src/session.mjs` — `sessionExists(id)` untuk memeriksa berkas sesi.
4. `src/auth.mjs` — penolakan 401/403 tidak lagi cuma berbunyi "Belum login": alasan
   dipetakan ke `sesi tidak ditemukan atau sudah dicabut di web` + kode `session_not_found`.
5. `bin/vkagent-cli.mjs` — exit code REPL diteruskan ke proses, jadi `vkagent-cli repl`
   keluar 1 saat sesi ditolak (bukan 0).
6. Mode plain (non-TTY / `VKAGENT_CLI_PLAIN=1`) ikut dipantau dengan interval yang sama.

Uji:

- `npm test` hijau (run.mjs 25, login.mjs 14, update.mjs 6, tui.mjs 35).
- Uji baru `test/login.mjs` (10): login lalu sesi dicabut saat terminal menganggur tanpa
  input apa pun -> exit 1 + `Session not found` + `login ulang`, token lokal bersih.
- Uji baru `test/login.mjs` (11): unit `startSessionWatch` untuk penolakan server dan sesi
  lokal terhapus.
- Uji TUI nyata (pty via `script`): layar penuh menampilkan pesan sesi tidak valid, keluar 1,
  `cliToken` di config kosong.

Paket: `vkagent-cli-1.2.11.tgz` (disalin ke `/home/freepi/vkagent-ai/data/cli/`).
Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.11.tgz`.
