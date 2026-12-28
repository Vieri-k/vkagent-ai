# vkagent-cli v1.2.10 — sesi dicabut di web = wajib login ulang

Laporan Pak Vieri: perangkat `vkagent-cli@VM-8-222-ubuntu` sudah dicabut (status DICABUT di
halaman API Key perangkat), tapi `vkagent-cli` di VM masih bisa masuk tanpa login ulang.

Sebab: CLI hanya memeriksa token di `~/.vkagent-cli/config.json` (ada/tidak + masa berlaku lokal)
dan tidak pernah menanyakan ke server. Token yang sudah dicabut tetap dianggap sah.

Perbaikan:

1. `src/auth.mjs`: `checkSession({ siteUrl, token })` — panggil `GET /api/auth/me`.
   Hasil: sah (`ok`), ditolak 401/403 (`revoked`), atau server tak terjangkau (`offline`).
2. `bin/vkagent-cli.mjs`:
   - `verifyAccountSession()` dipakai `requireReady()` (`run`/`exec`).
   - `ensureInteractiveLogin()` mengecek token sebelum masuk TUI (`vkagent-cli`, `continue`,
     `--session ... continue`). Bila ditolak: token lokal dihapus + pesan jelas; di TTY langsung
     masuk layar login lagi, di non-TTY keluar dengan exit 1.
   - `forgetLocalSession()` menghapus `cliToken`, `cliTokenExpiresAt`, `account`, dan `cred`
     (bila `cred` sama dengan token akun).
   - `whoami` ikut membersihkan token lokal saat ditolak.
3. `src/repl.mjs`: `revokedDuringSession()` dipanggil sebelum tiap giliran (TUI & mode plain) —
   sesi yang dicabut saat TUI masih terbuka ditolak pada pesan berikutnya, token lokal dihapus,
   CLI keluar (exit 1) dengan pesan login ulang.
4. Offline: bila server tak terjangkau, CLI memberi peringatan
   `Peringatan: sesi belum bisa diverifikasi...` lalu tetap jalan dengan token lokal.

Uji:

- `npm test` hijau (run.mjs 25 assert, login.mjs 12 uji, update.mjs 6, tui.mjs 35).
- Uji baru `test/login.mjs`: (a) token dicabut -> `run` ditolak + `cliToken`/`cred` kosong;
  (b) token dicabut saat REPL berjalan -> giliran berikutnya ditolak + exit 1;
  (c) server mati -> peringatan, bukan dianggap dicabut.

Paket: `vkagent-cli-1.2.10.tgz` (disalin ke `/home/freepi/vkagent-ai/data/cli/`).
Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.10.tgz`.
