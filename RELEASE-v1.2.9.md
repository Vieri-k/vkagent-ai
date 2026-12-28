# vkagent-cli v1.2.9 — login in-terminal: `vkagent-cli` langsung siap dipakai

Perubahan alur login sesuai arahan @developer-manager: user cukup menjalankan `vkagent-cli`
(tanpa subcommand) setelah install, tidak perlu mengetik `vkagent-cli login` lagi.

Alur baru (TTY Linux/macOS):

1. `vkagent-cli` dijalankan -> **splash screen** tampil dulu.
2. Bila belum login -> **layar login di terminal**: kotak rapi berisi URL login + kode perangkat,
   status `menunggu login di browser...` (spinner + sisa waktu kode), poll otomatis tiap 2 detik.
3. Begitu disetujui di web -> token disimpan (config mode 600) + sync model dari web
   (`baseUrl`, daftar model, model aktif) -> **langsung masuk TUI** terminal vkagent-cli.
4. `Ctrl+C` di layar login membatalkan (exit code 130) dan mengembalikan terminal bersih.
5. Tidak ada lagi error `vkagent-cli belum login. Jalankan: vkagent-cli login` di alur TTY
   (termasuk `vkagent-cli continue` dan `--session <id> continue`).

Back-compat:

- `vkagent-cli login` tetap ada sebagai alias; alurnya sama (kotak login -> sync -> TUI), kecuali
  `--no-repl` yang berhenti setelah login seperti sebelumnya.
- Non-TTY / `--plain` / `--no-login-screen` / `TERM=dumb`: URL + kode tetap dicetak sebagai baris
  teks (`Buka di browser: ...`, `Kode perangkat : ...`, `Menunggu persetujuan...`).
- `run`, `exec`, `whoami`, `doctor` tetap menolak dengan pesan jelas bila belum login di non-TTY.

Perubahan kode:

- `src/loginscreen.mjs` (baru): `buildLoginFrame()`, `startLoginView()`, `loginScreenEnabled()`.
- `bin/vkagent-cli.mjs`: `performLogin()`, `ensureInteractiveLogin()`, `cmdLogin()`,
  `cmdContinue()` dan cabang REPL memakai alur yang sama; VERSION 1.2.9; HELP diperbarui.

Uji:

- `npm test` hijau (run.mjs, login.mjs, update.mjs, tui.mjs — termasuk 3 test baru untuk layar login).
- Uji TTY nyata (PTY + server login tiruan): splash -> kotak login (URL + kode + `menunggu login di
  browser...`) -> disetujui -> token + model tersimpan -> TUI terbuka; tanpa pesan `belum login`.
- Uji `Ctrl+C` di PTY: pesan `Login dibatalkan.` + exit code 130.

Paket: `vkagent-cli-1.2.9.tgz` (juga disalin ke `/home/freepi/vkagent-ai/data/cli/`).
Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.9.tgz`.
