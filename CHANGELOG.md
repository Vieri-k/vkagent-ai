# Changelog

Semua perubahan penting paket `vkagent-ai`.

## [1.7.1] — 2026-12-29

Fix: model yang dipilih lewat `/model` tidak lagi dikembalikan ke model default web.

- Laporan Pak Vieri: sudah pilih `deepseek-v4.1-flash`, tapi `/model` berikutnya menandai
  `op/gpt-6-luna` sebagai model aktif. Sebabnya urutan pilih model saat sinkron dari web
  mendahulukan `res.model` (model aktif panel web) di atas `cfg.model` (pilihan pengguna).
- `src/repl.mjs`: `pickModelAfterSync(res, cfg)` — pilihan lokal menang selama model itu masih
  aktif di web; kalau dinonaktifkan di panel Configuration → Model, CLI ikut model aktif web.
  `baseUrl` + `cred` mengikuti entri model yang terpilih.
- Dipakai satu jalur di `/model` (TUI), `/model` baris-per-baris, dan `/model refresh`.
- Versi 1.7.1 diumumkan di situs akun (`data/cli-release.json`, `webapp/data/vkagent-cli-min-version.json`)
  sehingga CLI 1.7.0 diminta `vkagent-ai update`.
- Uji baru di `test/models.mjs`: pilihan lokal bertahan setelah sinkron ulang, dan pilihan lokal
  yang dinonaktifkan di web ikut ke model aktif web (10 uji lulus).

## [1.7.0] — 2026-12-29

WAJIB UPDATE: CLI yang belum diperbarui tidak bisa mengakses daftar model di web VK Agent 2.0.

- 2026-12-29 (revisi teks, permintaan Pak Vieri): semua pesan update kini bahasa Inggris —
  "Update available — please update vkagent-cli on your device (installed vX, latest vY).
  Run: vkagent-ai update". Berlaku di situs akun (`server.mjs`), webapp (`/api/vkagent/config`),
  `src/version.mjs`, dan pesan update di `bin/vkagent-ai.mjs`. Paket 1.7.0 di `/cli/` di-pack ulang
  (sha256 baru, versi tetap 1.7.0 supaya tidak memaksa update ulang).

- Situs akun (`vkagent-site`) menolak `GET /api/cli/config` dengan **HTTP 426** (`code:
  cli_outdated`) kalau header `x-vkagent-version` kosong atau lebih rendah dari versi di
  `data/cli-release.json`. Pesan: "Update tersedia — silakan perbarui vkagent-cli pada device
  Anda (terpasang vX, terbaru vY). Jalankan: vkagent-ai update".
- Panel model VK Agent 2.0 (`GET /api/vkagent/config` di webapp) punya pengecekan yang sama
  (versi minimum dibaca dari `webapp/data/vkagent-cli-min-version.json`, header
  `x-vkagent-version` diteruskan situs akun) → 426 untuk CLI versi lama.
- CLI (`src/version.mjs`): versi resmi `CLI_VERSION`, semua request ke situs akun mengirim
  `x-vkagent-version`. 426 → `code: cli_outdated`, pesan update, daftar model di `/model` tidak
  ditampilkan (cache tidak dihapus).
- Gerbang wajib-update di `bin/vkagent-ai.mjs`: sebelum `repl`/`run`/`exec`/`continue` CLI cek
  rilis terbaru; kalau ketinggalan versi → pesan update + exit 1. Bisa dimatikan untuk
  pengujian lewat `VKAGENT_AI_NO_UPDATE_GATE=1`.
- Uji baru: `test/models.mjs` (header versi + 426 tidak menghapus cache) dan `test/update.mjs`
  (perintah diblokir dengan pesan update saat versi tertinggal).

## [1.6.0] — 2026-12-29

Fix `/model` menampilkan model yang sudah dinonaktifkan di web VK Agent 2.0:

- `/model` (tanpa argumen, mode TUI maupun baris-per-baris) sekarang menarik ulang daftar
  model aktif dari web (`GET {siteUrl}/api/cli/config`) sebelum mencetak daftar, lalu menyimpan
  hasilnya ke `config.json`. Model yang centangnya dilepas di panel Configuration → Model
  langsung hilang dari daftar, dan model aktifnya mengikuti pilihan web.
- Kalau web tidak bisa dihubungi / token dicabut / panel kosong, `/model` tetap menampilkan
  daftar cache dan menyebut alasannya (`daftar tersimpan — gagal sinkron dari web: …`).
- Helper baru `refreshActiveModels()` di `src/repl.mjs` dipakai bersama TUI + mode plain.
- Uji baru `test/models.mjs` (6 uji): cache 3 model → web 1 model aktif → `/model` 1 model,
  sudah tersimpan di config, ikut berubah saat web mengaktifkan 2 model, dan tidak menghapus
  cache saat web error.

## [1.5.0] — 2026-12-29

P1 rencana tools & skills vkagent-ai (daya ingat & keahlian):

- **Skills** (`src/skills.mjs`): `SKILL.md` dibaca dari `~/.vkagent-ai/skills/<nama>/SKILL.md`
  dan `<workdir>/.vkagent-ai/skills/<nama>/SKILL.md` (proyek menimpa global). Daftar ringkas
  (nama + deskripsi dari frontmatter) masuk system prompt; isi lengkap dimuat on-demand lewat
  tool `skill` (`action=list` / `action=read` + `name`). Guard: nama dengan path/traversal,
  diawali titik, atau nama kredensial (`DENY`/`SENSITIVE_NAMES`) ditolak; symlink keluar folder
  skill ditolak; `SKILL.md` maks 512 KB dan isi dipotong 24 KB.
- **Memory** (`src/memory.mjs`): fakta proyek/preferensi user di `~/.vkagent-ai/memory/*.md`.
  Tool baru `memory_save` (`name`, `content`, `mode: append|replace`, anti-duplikat, file maks
  64 KB), `memory_list`, `memory_read`. Ringkasan memori (maks 2 KB, bukan dump) disuntik ke
  system prompt. Guard nama sama dengan skills.
- **`read_image`** (`src/tools.mjs`): baca PNG/JPEG di dalam workdir, deteksi MIME dari magic
  bytes, kirim ke model sebagai `image_url` base64 (pesan user setelah hasil tool). Batas ukuran
  file 2 MB (`MAX_IMAGE_BYTES`), hanya PNG/JPEG, path lewat guard workdir/symlink/kredensial.
  Bisa dimatikan lewat `config set vision false` (tool menjawab jelas bahwa nonaktif). Base64
  tidak dicetak ke output teks tool dan tidak disimpan ke `session.json`.
- **Ringkasan konteks otomatis** (`src/agent.mjs`): kalau riwayat sesi > `summaryThreshold`
  pesan (config baru, default 40), riwayat diringkas lewat LLM (fallback lokal bila gagal)
  menjadi 1 pesan summary `[Ringkasan riwayat sesi sebelumnya]`; field `summary` ikut tersimpan
  di `session.json` dan dipakai di sesi berikutnya.
- Config baru: `vision` (default `true`), `summaryThreshold` (default `40`), keduanya tampil di
  `config show`. Label TUI untuk tool baru (`src/tui.mjs`).
- Test baru di `test/run.mjs`: skills (daftar ringkas di prompt + isi on-demand + guard nama),
  memory (save/list/read, dedupe, replace, guard, ringkasan ≤ 2 KB masuk prompt), `read_image`
  (image_url base64, batas ukuran, non-gambar, vision=false, kredensial), dan ringkasan konteks
  otomatis (riwayat > N → 1 pesan summary + tersimpan di sesi).

## [1.4.0] — 2026-12-29

P0 rencana tools & skills vkagent-ai (fondasi agent):

- **AGENTS.md**: dibaca otomatis dari workdir (maks 8 KB, dipotong dengan penanda) dan
  disisipkan ke system prompt; system prompt dasar tetap ada.
- **Tool `glob`**: cari file dengan pola (`**/*.js`, `{a,b}`), menghormati `.gitignore`
  sederhana; file kredensial (`DENY`/`SENSITIVE_NAMES`) tetap diblokir.
- **Tool `todo`**: rencana kerja per sesi (`add`/`toggle`/`list`), tersimpan di
  `todos` pada `session.json` dan dilanjutkan di sesi berikutnya.
- **Tool `web_fetch`**: hanya http/https, menolak alamat internal (`localhost`, `127.x`,
  `10.x`, `172.16-31.x`, `192.168.x`, `169.254.x`, `::1`, plus cek hasil DNS), timeout,
  maksimal redirect 4, hasil teks dipotong ~20 KB.
- **Tool `web_search`**: provider default `tavily` (bisa `brave`/endpoint kustom lewat
  `searchEndpoint`). API key dari config (`searchApiKey` / env `VKAGENT_AI_SEARCH_API_KEY`),
  dimasking di `config show` dan tidak pernah masuk prompt/log/output tool. Tanpa key,
  tool menjawab jelas bahwa `web_search` nonaktif.
- **Eksekusi tool paralel**: semua panggilan tool dalam satu langkah yang saling lepas
  dijalankan dengan `Promise.all`; `approve` tetap dipanggil berurutan dan pesan tool
  disusun urut sesuai `tool_call_id`.
- `SYSTEM_PROMPT` menyebut tool baru; guard path/symlink/kredensial lama dipertahankan.
- Test baru di `test/run.mjs` untuk AGENTS.md, glob, todo (+persist), web_fetch/web_search,
  dan eksekusi paralel.

## [1.3.0] — 2026-12-28

Rebranding penuh `vkagent-cli` -> `vkagent-ai`: nama paket npm, perintah terminal, folder
config `~/.vkagent-ai` (migrasi otomatis dari `~/.vkagent-cli`), env `VKAGENT_AI_*`
(env lama `VKAGENT_CLI_*` tetap dibaca), user-agent & device name default.
Perintah lama `vkagent-cli` tetap jalan sebagai alias bin.

## [1.2.11] — 2026-12-28

- **Bug: sesi dihapus saat terminal terbuka, terminal tetap bisa dipakai.** Pemantau sesi
  (`startSessionWatch`) mengecek ulang token ke `GET /api/auth/me` tiap 10 detik
  (`VKAGENT_CLI_SESSION_WATCH_MS`, 0 = mati) selama TUI/REPL terbuka. Saat ditolak: token
  lokal dihapus, giliran yang sedang jalan dibatalkan, terminal menampilkan
  `Session not found / session not valid … Silakan login ulang: vkagent-cli login` lalu keluar 1.
- Sesi yang dihapus dari disk (`sessions rm`) saat masih terbuka juga ketahuan:
  `Session not found — sesi <id> sudah dihapus`.
- Penolakan 401/403 dipetakan ke alasan yang jelas (`sesi tidak ditemukan atau sudah dicabut
  di web`, kode `session_not_found`), bukan sekadar `Belum login`.
- Exit code REPL diteruskan ke proses (`vkagent-cli repl` keluar 1 saat sesi ditolak).
- Mode plain (non-TTY) ikut dipantau.

## [1.2.10] — 2026-12-28

- **Bug: sesi yang dicabut di web masih bisa dipakai masuk CLI.** `vkagent-cli` dulu hanya
  memeriksa `cliToken` di `~/.vkagent-cli/config.json` (masa berlaku lokal), tidak pernah
  menanyakan ke server, jadi setelah perangkat dicabut dari halaman "API Key perangkat"
  (`vkagent-cli@VM-...` berstatus DICABUT) CLI di VM tetap masuk TUI tanpa login ulang.
- Kini token diverifikasi ke `GET /api/auth/me` (fungsi baru `checkSession()` di `src/auth.mjs`):
  - sebelum masuk TUI/REPL (`vkagent-cli`, `continue`, `--session ... continue`) dan sebelum
    `run`/`exec` (`requireReady`/`ensureInteractiveLogin`);
  - sebelum tiap giliran di REPL (TUI & mode plain) lewat `revokedDuringSession()` — jadi sesi yang
    dicabut saat TUI masih terbuka langsung ditolak pada pesan berikutnya.
- Kalau server menjawab 401/403: token lokal (`cliToken`, `cliTokenExpiresAt`, `account`, dan `cred`
  bila sama dengan token akun) dihapus, CLI keluar dengan pesan
  "Sesi di perangkat ini sudah dicabut di web... silakan login ulang: vkagent-cli login".
  Di TTY alur `vkagent-cli` langsung menampilkan layar login lagi.
- `whoami` juga membersihkan token lokal saat ditolak server.
- Server tak terjangkau (offline) tidak mengunci CLI: muncul peringatan
  `Peringatan: sesi belum bisa diverifikasi...` lalu tetap jalan dengan token lokal.
- `bin/vkagent-cli.mjs`: `sessionRevokedLine()`, `forgetLocalSession()`, `verifyAccountSession()`;
  `src/repl.mjs`: `revokedDuringSession()`; `src/auth.mjs`: `checkSession()`.
- Uji baru di `test/login.mjs`: token dicabut -> `run` diblokir + token lokal bersih; token dicabut
  saat REPL berjalan -> giliran ditolak; server mati -> tetap jalan dengan peringatan.

## [1.2.9] — 2026-12-28

- **Alur login jadi in-terminal (tanpa `vkagent-cli login` manual).** Setelah install, cukup jalankan
  `vkagent-cli` (tanpa subcommand): splash screen tampil dulu -> bila belum login muncul layar login
  dalam kotak rapi berisi URL login + kode perangkat + status `menunggu login di browser...` (spinner,
  sisa waktu kode, poll otomatis tiap 2 detik) -> begitu disetujui di web, token disimpan (mode 600)
  + model ditarik dari web (`/api/cli/config`) -> **langsung masuk TUI** tanpa perlu login lagi.
- `vkagent-cli login` tetap ada sebagai alias/back-compat (alur sama, setelah login langsung TUI).
- `Ctrl+C` di layar login membatalkan (exit code 130), kotak dibersihkan, terminal dipulihkan.
- Tidak ada lagi pesan `vkagent-cli belum login. Jalankan: vkagent-cli login` di alur TTY
  (termasuk `vkagent-cli`, `vkagent-cli continue`, dan `--session <id> continue` yang kini ikut
  melewati layar login di terminal). Non-TTY/`run`/`exec` tetap menolak dengan pesan jelas.
- Flag baru `--no-login-screen` (tampilkan URL + kode sebagai baris teks biasa); `--plain` /
  `VKAGENT_CLI_PLAIN=1` / `TERM=dumb` juga otomatis memakai baris teks.
- `src/loginscreen.mjs`: `buildLoginFrame()`, `startLoginView()`, `loginScreenEnabled()`.
  `bin/vkagent-cli.mjs`: `performLogin()`, `ensureInteractiveLogin()`, `cmdLogin()`.
- Uji baru di `test/tui.mjs`: frame kotak (URL + kode + status menunggu + sisa waktu), status
  akhir approved/denied, lebar sempit 40 kolom, gerbang TTY/plain.

## [1.2.8] — 2026-12-28

- **`uninstall --purge` tidak lagi mentok di EACCES.** Kalau paket global dipasang sebagai root
  (`/usr/lib/node_modules/vkagent-cli`), `npm uninstall -g` gagal saat rename karena butuh hak admin,
  dan pesan lama hanya menyuruh mengulang perintah yang sama.
  Kini: bila `npm` menolak dengan EACCES/EPERM dan sesi TTY, CLI mencoba `sudo npm uninstall -g vkagent-cli`;
  di non-TTY pesan menyebut sebabnya + perintah tepat: `sudo npm uninstall -g vkagent-cli`, plus
  fallback `sudo rm -rf <npm root -g>/vkagent-cli <npm prefix -g>/bin/vkagent-cli` lalu `which vkagent-cli`.
- Tanpa `--purge`, langkah terakhir juga mengingatkan varian `sudo` bila npm global milik root.
- `bin/vkagent-cli.mjs`: `removeGlobalPackage()`, `reportGlobalRemoveFailure()`, `npmGlobalPaths()`, `isPermissionError()`.
- Uji baru di `test/run.mjs`: npm palsu ber-EACCES -> exit 1, pesan memuat `sudo npm uninstall -g vkagent-cli`
  dan path hapus manual.

## [1.2.7] — 2026-12-28

- **Bug: "Sesi <id> tersimpan" padahal sesi tidak bisa dilanjutkan.** Keluar dari TUI/REPL
  tanpa satu pun percakapan berhasil dicatat (mis. langsung `/exit`, `Ctrl+C`, atau semua gilasan
  gagal) tetap mencetak baris "Sesi <id> tersimpan"; berkasnya memang tidak pernah ditulis,
  sehingga `vkagent-cli --session <id> continue` menjawab "tidak ditemukan". Kini baris petunjuk
  hanya muncul kalau berkas sesi benar-benar tertulis; sesi kosong diumumkan apa adanya
  ("Sesi <id> kosong (belum ada percakapan), jadi tidak disimpan").
- Kegagalan menulis berkas sesi (izin, disk penuh, HOME beda) tidak lagi ditelan diam-diam:
  `run`/`exec`/TUI mencetak `GAGAL menyimpan sesi <id>: <sebab>`.
- Pesan sesi tidak ditemukan menjelaskan sebabnya: sesi tanpa percakapan tidak disimpan.
- `src/repl.mjs`: `persistSession()`, `emptySessionLine()`, `saveFailedLine()`.

## [1.2.6] — 2026-12-28

- **Keluar tanpa menghapus riwayat terminal**: `/exit`, `/quit`, `Ctrl+C`, `Ctrl+D`, dan jalur
  error kini hanya menghapus blok tampilan vkagent-cli di tempatnya (barisnya dikosongkan satu
  per satu). Perintah-perintah yang sudah dijalankan sebelumnya di terminal server tetap terlihat
  — tidak ada lagi `ESC[2J` / `ESC[3J` seperti mode `clear`.
- Setelah keluar muncul satu baris petunjuk:
  `Sesi <id> tersimpan. Untuk melanjutkan sesi ini, jalankan: vkagent-cli --session <id> continue`
  (sebelumnya baris perpisahan dihapus total di v1.2.5).
- Mode `--plain` di TTY tidak lagi menghapus layar; petunjuk lanjut sesi juga dicetak.
- `--keep-screen` / `VKAGENT_CLI_KEEP_SCREEN=1` tetap ada untuk membiarkan transcript tampil.

## [1.2.5] — 2026-12-28

- **Terminal bersih setelah `/exit`**: keluar dari CLI (lewat `/exit`, `/quit`, `Ctrl+C`,
  `Ctrl+D`, maupun jalur error) menghapus layar TUI sekaligus scrollback-nya
  (`ESC[2J ESC[3J ESC[H`), jadi tidak ada bekas baris vkagent-cli yang tertinggal —
  yang terlihat hanya terminal asal dengan prompt lagi. Baris perpisahan
  "Sesi … tersimpan" tidak lagi dicetak supaya layar benar-benar bersih.
- Berlaku di mode TUI inline dan mode `--plain` (saat stdout TTY). Mode `--alt-screen`
  memang sudah mengembalikan isi terminal sebelumnya.
- Flag baru `--keep-screen` (atau env `VKAGENT_CLI_KEEP_SCREEN=1`) untuk mempertahankan
  transcript di layar seperti perilaku lama.

## [1.2.4] — 2026-12-27

- **Lanjutkan sesi tertentu setelah logout**: `vkagent-cli --session <id> continue` membuka
  sesi yang id-nya disebut (id lengkap, atau potongan awal yang unik seperti `20261227-2217`).
  Id salah / ambigu ditolak dengan pesan jelas dan exit code 1 / 2.
- Bentuk lain: `vkagent-cli --session <id>` (buka terminal di sesi itu),
  `vkagent-cli --session <id> run "<tugas>"` (sekali jalan dengan riwayat sesi itu),
  `vkagent-cli sessions resume <id>`, dan `vkagent-cli sessions list` kini menampilkan
  baris `Lanjutkan sesi: vkagent-cli --session <id> continue`.
- `logout` tidak menghapus sesi; setelah login lagi CLI menyebut jumlah sesi tersimpan
  beserta contoh perintah untuk melanjutkannya. `/session` di TUI dan mode `--plain`
  menampilkan perintah `continue` untuk sesi yang sedang dibuka.
- Perbaikan mode `--plain`: stdin yang langsung EOF (pipa, cron, agen lain) tidak lagi
  membuat REPL menggantung — baris ditampung lewat event sehingga `continue` selesai normal.

## [1.2.3] — 2026-12-27

- **Menu slash muncul otomatis saat mengetik `/`** di kotak input TUI: daftar perintah
  (`/help`, `/model`, `/cwd`, `/session`, `/clear`, `/exit`, `/quit`) beserta deskripsi
  singkat tampil tepat di atas kotak input, dan ikut menyaring saat huruf berikutnya diketik
  (`/m` -> `/model`).
- Navigasi menu: panah atas/bawah pindah pilihan (▸), `Tab` mengisi kotak input, `Enter`
  memilih perintah yang sedang disorot lalu `Enter` lagi menjalankannya (kalau perintah sudah
  diketik persis, sekali Enter langsung jalan), `Esc` menutup menu tanpa menghapus ketikan.
- Mode baris-per-baris (`--plain`): mengetik `/` lalu Enter menampilkan daftar perintah yang
  sama; pesan "perintah tidak dikenal" kini mengarahkan ke `/`.
- `/compact` dan `/expand` yang belum pernah diimplementasikan dihapus dari daftar saran
  supaya menu hanya berisi perintah yang benar-benar jalan.
- Baris sambutan TUI: "Ketik / untuk daftar perintah". Teks `/help` menjelaskan cara pakai menu.

## [1.2.2] — 2026-12-27

- **Layar hitam setelah terminal diklik diperbaiki dari akarnya**: TUI **tidak lagi memakai
  alternate screen** (`\x1b[?1049h`). Semua frame digambar di layar utama sebagai blok yang
  ditimpa di tempat (`\x1b[NA` + `\x1b[2K`), jadi klik, scroll, resize, atau SSH putus tidak
  bisa lagi menampilkan buffer kosong. Transcript juga tetap terlihat setelah CLI ditutup.
- Urutan **mouse & focus** dari klik terminal (`ESC[<…M/m`, `ESC[M`, `ESC[I`, `ESC[O`) dibuang;
  sebelumnya terbaca sebagai `Esc` + teks yang masuk ke kotak input.
- Resize terminal membersihkan gambar lama lalu menggambar ulang.
- Flag `--alt-screen` / `VKAGENT_CLI_ALT_SCREEN=1` hanya kalau layar alternatif memang diinginkan.
- Loading screen ikut digambar di layar utama dan dihapus bersih sebelum TUI masuk.
- `doctor` baris `terminal` menyebut mode tampilan yang aktif.

## [1.2.1] — 2026-12-27

- **Layar hitam diobati**: setiap jalur keluar kini menutup layar alternatif dan menampilkan
  kursor lagi (`exit`, `SIGINT`, `SIGTERM`, `SIGHUP`, error tak tertangani) — terminal tidak
  pernah tertinggal hitam tanpa prompt lagi.
- Loading screen **keluar dari layar alternatif** sebelum TUI masuk (sebelumnya masuk dua kali,
  yang di sebagian terminal membuat layar kosong).
- Kalau TUI gagal total, CLI **otomatis jatuh ke mode baris-per-baris** dan memberi tahu
  penyebabnya, bukan mati di layar hitam.
- Flag baru `--plain`; `TERM=dumb` dan `VKAGENT_CLI_PLAIN=1` kini juga mematikan loading screen.
- `vkagent-cli doctor` menampilkan baris **terminal**: TTY stdin/stdout, `TERM`, ukuran layar,
  dan mode tampilan yang dipakai.

## [1.2.0] — 2026-12-27

- **Tampilan CLI dirombak total**: `vkagent-cli` di TTY kini membuka **loading screen**
  (logo + bar progres + langkah nyata: konfigurasi, akun, model, direktori kerja) lalu masuk
  **TUI layar penuh** — transcript, garis pemisah, kotak input, dan status bar.
- Transcript meniru tampilan terminal modern: blok `Thought · ctrl+t to expand` (dari
  `reasoning_content` model), baris tool `✓ Ran <perintah> · 1.2s · 42 lines`, galat merah
  `Error: ... ×N` (tool yang sama gagal berulang dihitung otomatis).
- Kotak input dengan placeholder `Try "check disk & memory" or "start a new project" · /help
  for commands`, kursor blok, riwayat `↑`/`↓`, `Tab` melengkapi perintah slash, paste bracket.
- Tombol: `Ctrl+T` buka/lipat blok Thought & hasil tool, `PgUp`/`PgDn` gulir, `Esc` balik ke
  bawah atau batalkan proses, `Ctrl+C` batalkan/keluar, `Ctrl+D` keluar.
- Status bar: `◉ <model> · free · thinking: medium ~` + baris sesi (`sesi`, `izin`, `workdir`,
  versi, `● shield`).
- Mode `policy: ask` kini bertanya di dalam TUI (bukan readline), jadi tidak merusak tampilan.
- `--no-splash`, `VKAGENT_CLI_NO_SPLASH=1`, `VKAGENT_CLI_SPLASH_MS=<ms>` (0 = mati),
  `VKAGENT_CLI_PLAIN=1` untuk mode baris-per-baris lama. Non-TTY tetap mode plain.
- Sesi yang dilanjutkan (`continue` / `resume`) dirender ulang ke transcript TUI.
- Test baru `test/tui.mjs` (14 kasus render + key parser + splash) dan `test/mock-llm.mjs`
  (server SSE palsu untuk uji alur penuh).

## [1.1.5] — 2026-12-27

- `/model <nama>` di REPL kini **menyimpan pilihan ke `config.json`** (`model` + `baseUrl` + `cred`
  model itu), jadi setelah CLI ditutup pun model pilihan tetap terpakai, tidak kembali ke default web.
- `/model <nomor>` memilih model berdasarkan nomor urut daftar (`/model 2`), jadi tidak perlu
  mengetik id panjang dengan garis miring.
- Daftar `/model` bernomor dan tidak lagi menulis `nama (id)` ganda saat nama = id.
- `/model refresh` tetap menarik ulang daftar + model default dari web.

## [1.1.4] — 2026-12-27

- **Pengaturan model dipusatkan di web VK Agent v2.0** (menu Configuration > Model).
  Setelah `vkagent-cli login` berhasil, CLI menarik `baseUrl` + daftar model aktif dari
  `GET /api/cli/config` (situs akun) dan menyimpannya ke `config.json` — jadi tidak perlu
  lagi `vkagent-cli config set baseUrl ...` dan `config set model ...`.
- `/model` di REPL langsung menampilkan daftar model hasil pengaturan web; `/model <nama>`
  mengganti model, `/model refresh` menarik ulang daftar dari web tanpa keluar REPL.
- Perintah baru `vkagent-cli config sync` untuk menarik ulang pengaturan model; `run`/`exec`/
  `continue`/REPL juga mencoba sinkron otomatis kalau konfigurasi belum lengkap.
- Kalau panel web belum punya model aktif, pesan galatnya jelas (arahkan ke
  Configuration > Model), bukan lagi menyuruh isi endpoint manual.
- Situs akun: endpoint `GET /api/cli/config` (butuh token login CLI) membaca pengaturan dari
  panel model hq-chat (127.0.0.1:3100) sehingga satu sumber kebenaran.

## [1.1.3] — 2026-12-27

- **Auto-update**: `vkagent-cli update` (unduh + pasang sendiri), `update --auto`
  (tanpa konfirmasi), `update --check` (lapor saja), `update --force` (pasang walau sama).
- Situs vkagent-ai menyediakan `GET /api/cli/latest` (metadata versi + sha256) dan
  `GET /cli/vkagent-cli-<versi>.tgz` (unduhan paket), jadi user tidak perlu cari file `.tgz`.
- Setiap perintah biasa cek versi di latar belakang (cache harian 24 jam, non-blocking) dan
  menampilkan `versi baru vX tersedia`; bisa dimatikan lewat `VKAGENT_CLI_NO_UPDATE_CHECK=1`.
- Config baru `autoUpdate` (default `false`): kalau `true`, rilis baru langsung dipasang
  otomatis di proses terpisah saat ketahuan.
- Verifikasi sha256 paket sebelum dipasang; fallback pemasangan npm -> self-replace -> sudo npm.

## [1.1.2] — 2026-12-27

- `vkagent-cli login` tanpa `--site` sekarang langsung jalan: `siteUrl` default
  `https://vkagent-ai.vieni.my.id` (situs dev). Produksi (domain `.id`/`.com`) tinggal timpa
  lewat `--site`, env `VKAGENT_CLI_SITE`, atau `config set siteUrl`.
- Pesan galat `siteUrl belum diatur` tidak muncul lagi pada pemakaian normal.

## [1.1.1] — 2026-12-27

- Login akun wajib (device flow) sebelum CLI bisa dipakai: `vkagent-cli login`.
- REPL interaktif dengan slash command (`/help`, `/cwd`, `/model`, `/clear`, `/session`).
- Tool ngoding: `bash`, `read_file`, `write_file`, `edit_file`, `grep`, `list_dir`.
- Mode headless NDJSON (`exec --json`, `schema`) untuk dikendalikan agen CLI lain.
- Kebijakan izin: `policy: auto` (default) atau `ask` (di non-TTY ditolak).
- Streaming SSE keluar + penyimpanan sesi di `~/.vkagent-cli/sessions/<id>.json`.
- Paket `.tgz` disertakan di repo: `vkagent-cli-1.1.2.tgz` (instalasi offline/server kosong).
- Skrip installer server kosong: `scripts/install-server-kosong.sh`.
