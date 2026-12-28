# VK Agent CLI (`vkagent-cli`) v1.2.9

Coding agent terminal untuk **agen CLI** (OpenAI-compatible), pelengkap `vkagent` v2.0.0
yang dipakai untuk server/gateway. Nol dependensi (Node >= 20), paket `.tgz` ±12 kB.

Bedanya dengan `vkagent`:
- **Streaming keluar** (delta teks tampil saat model menjawab, SSE bertahap).
- **Tool khusus ngoding**: `bash`, `read_file` (bernomor baris), `write_file`, `edit_file`
  (pengganti teks persis, wajib cocok 1x), `grep` (regex + skip `node_modules`/`.git`), `list_dir`.
- **Sesi** tersimpan di `~/.vkagent-cli/sessions/<id>.json` — tetap ada setelah logout, dan bisa
  dilanjutkan sesi mana pun lewat `vkagent-cli --session <id> continue`.
- **REPL interaktif** dengan slash command (`/help`, `/cwd`, `/model`, `/clear`, `/session`).
- **Mode headless NDJSON** untuk dijalankan/dikendalikan CLI agent lain (`exec --json` + `schema`).
- **Kebijakan izin**: `policy: auto` (default) atau `ask` (konfirmasi tiap tool; di non-TTY ditolak).

## Instalasi

**Di server build (folder paket ada di sini):**

```bash
cd workspace/developer/vkagent-cli
npm install -g ./vkagent-cli-1.2.9.tgz     # atau: npm install -g .

vkagent-cli                                    # splash -> layar login di terminal -> TUI
#   -> URL + kode perangkat tampil di kotak, klik Setujui di browser, otomatis lanjut ke TUI
#   -> baseUrl + daftar model otomatis diambil dari web VK Agent (Configuration > Model)
vkagent-cli config set workdir /srv/proyek
vkagent-cli config sync                        # tarik ulang daftar model kapan saja
vkagent-cli doctor --ping
```

**Di server kosong:** folder `workspace/developer/vkagent-cli` tidak ada di sana. Bawa file
`vkagent-cli-1.2.9.tgz` (scp dari server build) atau publish ke npm dulu, pastikan Node 20+,
lalu `sudo npm install -g ./vkagent-cli-1.2.9.tgz`. Panduan lengkap langkah demi langkah (termasuk
login akun, pengaturan model terpusat di web, troubleshooting): `workspace/06-reports/developer/2026-12-27-panduan-instalasi-vkagent-cli-server-kosong.md`
atau jalankan `scripts/install-server-kosong.sh` di server tujuan.

## Tampilan terminal (TUI) — v1.2.0+ (layar utama sejak v1.2.2)

Sejak v1.2.0 `vkagent-cli` (tanpa argumen, di TTY) membuka **loading screen** sebentar, lalu
masuk **terminal layar penuh**: transcript yang bisa dilipat, garis pemisah, kotak input, dan
status bar model + sesi di baris paling bawah.

Sejak v1.2.2 TUI digambar di **layar utama** (tidak memakai alternate screen `?1049h`), jadi
klik mouse, scroll, resize, atau sesi SSH yang putus tidak pernah mengosongkan layar —
isi transcript tetap terlihat, termasuk setelah CLI ditutup. Urutan mouse/focus dari klik
dibuang, bukan diketik ke kotak input. Butuh layar alternatif lagi? Jalankan dengan
`--alt-screen` atau `VKAGENT_CLI_ALT_SCREEN=1`.

```
❯ cek disk & memory

Thought · ctrl+t to expand

✓ Ran ls -la /srv/proyek · 42 lines

Selesai. Isi direktori sudah dicek.
────────────────────────────────────────────────────────────────────
│ ▌ Try "check disk & memory" or "start a new project" · /help for commands
│ ◉ DeepSeek V4.1 Flash · free · thinking: medium ~
│ sesi 20261227-193444-ab12 · izin auto · /srv/proyek · v1.2.0 · ● shield
```

Tombol di TUI:

| Tombol | Fungsi |
| :--- | :--- |
| `Enter` | kirim prompt / perintah slash |
| `Ctrl+T` | buka/lipat blok `Thought` & hasil tool (dari yang terbaru ke atas) |
| `PgUp` / `PgDn` | gulir transcript · `Esc` kembali ke bawah |
| `↑` / `↓` | riwayat prompt |
| `Tab` | isi perintah slash yang sedang disorot di menu |
| `↑` / `↓` (saat menu `/` terbuka) | pindah pilihan menu |
| `Esc` (saat menu `/` terbuka) | tutup menu tanpa menghapus ketikan |
| `Ctrl+C` | batalkan proses yang jalan, atau keluar saat senggang |
| `Ctrl+D` | keluar |

- **Menu slash**: ketik `/` di kotak input -> daftar perintah (`/help`, `/model`, `/cwd`,
  `/session`, `/clear`, `/exit`, `/quit`) + deskripsinya muncul tepat di atas kotak input dan
  ikut menyaring saat Anda mengetik (`/m` -> `/model`). `Enter` memilih yang disorot, `Enter`
  lagi menjalankannya. Di mode `--plain`, `/` + Enter menampilkan daftar yang sama.
- Blok `Thought` muncul kalau model mengirim `reasoning_content` (mis. DeepSeek R1/V4 Flash).
- Baris tool: `✓ Ran <perintah> · 1.2s · 42 lines`; gagal → `✗` merah. Enter tool yang sama dua kali
  berturut-turut digabung jadi `×2`.
- Loading screen bisa dilewati: `vkagent-cli --no-splash`, `VKAGENT_CLI_NO_SPLASH=1`, atau
  `VKAGENT_CLI_SPLASH_MS=0` (atur durasi dalam ms lewat `VKAGENT_CLI_SPLASH_MS`).
- Terminal non-TTY / pipa tetap memakai REPL baris-per-baris lama (`VKAGENT_CLI_PLAIN=1` atau
  `--plain` untuk paksa mode itu; `TERM=dumb` juga otomatis mode baris-per-baris).
- Terminal selalu dipulihkan saat keluar lewat jalur mana pun (Ctrl+C, error, `SIGTERM`, `SIGHUP`).
  Kalau layar hitam terlanjur terjadi: `vkagent-cli version` harus 1.2.2+, lalu cek
  `vkagent-cli doctor` (baris `terminal`). Dari sesi versi lama: `stty sane; printf '\033[0m\033[?25h\033[?1049l'; reset`.

## Ganti model di dalam REPL

Semua model yang dicentang aktif di web VK Agent (Configuration > Model) muncul di `/model`:

```
vkagent-cli> /model
model aktif:
  * 1. de/deepseek-v4-flash-vision-exp
    2. op/gpt-6-luna
model: de/deepseek-v4-flash-vision-exp

vkagent-cli> /model op/gpt-6-luna     # atau: /model 2
model: op/gpt-6-luna (tersimpan)
```

Pilihan model langsung dipakai untuk balasan berikutnya dan disimpan ke `config.json`, jadi
sesi berikutnya tetap memakai model itu sampai diganti lagi atau `/model refresh` menarik ulang
default dari web.

## Auto-update

Sejak v1.1.3 update tidak lagi lewat unduh `.tgz` manual:

```bash
vkagent-cli update            # cek versi terbaru, unduh, pasang sendiri (tanya dulu)
vkagent-cli update --auto     # pasang tanpa tanya (cocok untuk skrip)
vkagent-cli update --check    # hanya lapor ada versi baru atau tidak
vkagent-cli config set autoUpdate true   # tiap ada rilis baru, pasang otomatis di latar belakang
```

Cara kerjanya:
- `GET {siteUrl}/api/cli/latest` -> `{ version, tgzUrl, sha256, size }` (situs vkagent-ai).
- Paket diunduh dari `{siteUrl}/cli/vkagent-cli-<versi>.tgz`, dicek `sha256`-nya sebelum dipasang.
- Pemasangan: `npm install -g` bila prefix npm bisa ditulis; kalau tidak, isi folder paket
  ditimpa langsung (self-replace); kalau itu pun tidak bisa, `sudo npm install -g`.
- Setiap perintah biasa ikut cek versi di latar belakang (cache 24 jam, maks 1 request/hari,
  tidak menahan perintah) lalu muncul `vkagent-cli: versi baru vX tersedia ...`.
  Matikan dengan env `VKAGENT_CLI_NO_UPDATE_CHECK=1` atau flag `--quiet`/`--json`.

## Login wajib (device flow, pola `gh auth login`)

Semua layanan vkagent wajib login pakai akun terdaftar. `run`, `exec`, `repl`, dan `doctor`
menolak jalan sebelum login.

**Alur in-terminal sejak v1.2.9.** Setelah install cukup jalankan `vkagent-cli` (tanpa subcommand):

```text
$ vkagent-cli
<loading screen tampil dulu>

  ╭───────────────────────────────────────────────────────╮
  │ LOGIN AKUN VK AGENT                                   │
  │                                                       │
  │ Buka di browser:                                      │
  │ <url-situs-akun>/device?code=VK-7QK2-9XPD             │
  │                                                       │
  │ Kode perangkat:                                       │
  │ VK-7QK2-9XPD                                          │
  │                                                       │
  │ ⠋ menunggu login di browser...  ·  sisa 9:58          │
  │ Ctrl+C untuk batal                                    │
  ╰───────────────────────────────────────────────────────╯
> Login berhasil sebagai Tirta (@tirta).
> Token tersimpan di ~/.vkagent-cli/config.json (mode 600)
> Model dari web: 2 tersedia, aktif op/gpt-6-luna.
> <TUI terminal langsung terbuka>
```

- Layar login muncul otomatis bila belum login; URL + kode perangkat ada di dalam kotak,
  status `menunggu login di browser...` dengan spinner, dan poll berjalan otomatis.
- Begitu disetujui di web: token disimpan (mode 600), baseUrl + daftar model ditarik dari web,
  lalu **langsung masuk TUI** — tidak perlu menjalankan `vkagent-cli login` lagi.
- `Ctrl+C` membatalkan login (exit code 130) dan mengembalikan terminal bersih.
- `vkagent-cli login` tetap ada sebagai alias/back-compat (alur sama; setelah login langsung TUI).
- Ingin URL + kode sebagai baris teks biasa (tanpa kotak): `vkagent-cli --no-login-screen`,
  `--plain`, atau `VKAGENT_CLI_PLAIN=1`.
- Di non-TTY (pipa/agen lain), URL + kode tetap dicetak sebagai baris teks.

Alur device flow-nya sendiri tidak berubah:

```text
Buka di browser: <url-situs-akun>/device?code=VK-7QK2-9XPD
Kode perangkat   : VK-7QK2-9XPD
Kode berlaku 10 menit.
Menunggu persetujuan... (Ctrl+C untuk batal)
Login berhasil sebagai Tirta (@tirta).
Token tersimpan di ~/.vkagent-cli/config.json (mode 600)
```

- CLI `POST {site}/api/device/start` -> dapat `device_code` + `user_code` (berlaku 10 menit).
- Kamu login di situs, buka `/device?code=...`, cek nama perangkat + IP, klik **Setujui**.
- CLI polling `POST {site}/api/device/poll` tiap 2 detik; setelah disetujui server menerbitkan
  token `vk_live_...` (berlaku 30 hari, disimpan hash-nya di server).
- Token dipakai sebagai `Authorization: Bearer vk_live_...` dan ditulis ke `cred` + `cliToken`.
- `vkagent-cli logout` mencabut token di server (`revoked_at`); daftar perangkat bisa dicabut
  juga dari halaman **Akun** di situs.
- Status lain: `pending`, `expired`, `denied`, `consumed` — CLI berhenti dengan pesan jelas.

Site login **default ke `https://vkagent-ai.vieni.my.id`** (situs dev), jadi `vkagent-cli login` cukup tanpa `--site`.
Untuk produksi (domain `.id` / `.com`) timpa lewat flag atau env: `--site <url>` / `VKAGENT_CLI_SITE`, atau `vkagent-cli config set siteUrl <url>`.

## Perintah

| Perintah | Fungsi |
| :--- | :--- |
| `vkagent-cli login [--site <url>] [--device <nama>]` | alias/back-compat alur login in-terminal (device flow), simpan token mode 600; `--site` opsional (default situs dev) |
| `vkagent-cli whoami` | tampilkan akun yang login + masa berlaku token |
| `vkagent-cli logout` | cabut token akun di perangkat ini |
| `vkagent-cli uninstall [--yes] [--keep-data] [--purge]` | copot agent di perangkat ini: cabut token, hapus config + sesi, opsional copot paket global |
| `vkagent-cli` | splash -> (bila belum login) layar login in-terminal -> TUI (default bila TTY) |
| `vkagent-cli run "<tugas>"` | sekali jalan, cetak jawaban akhir (streaming) |
| `vkagent-cli exec "<tugas>" --json` | headless, event NDJSON untuk agen CLI lain |
| `vkagent-cli continue` | lanjutkan sesi terakhir di workdir ini |
| `vkagent-cli --session <id> continue` | lanjutkan sesi tertentu (id lengkap atau potongan awal yang unik) |
| `vkagent-cli --session <id>` | buka terminal langsung di sesi itu |
| `vkagent-cli --session <id> run "<tugas>"` | sekali jalan dengan riwayat sesi itu |
| `vkagent-cli sessions [list\|show <id>\|resume <id>\|rm <id>]` | kelola riwayat sesi |
| `vkagent-cli init [--base-url --key --model --workdir --ask --no-bash]` | tulis `~/.vkagent-cli/config.json` (mode 600); kredensial manual, opsional |
| `vkagent-cli config show` / `set <field> <nilai>` | lihat / ubah config (kredensial dimasking) |
| `vkagent-cli doctor [--ping]` | cek Node, config, status login, kredensial, workdir, ping model |
| `vkagent-cli update [--auto] [--check] [--force]` | cek versi terbaru di situs, unduh + pasang sendiri (`--auto` = tanpa tanya) |
| `vkagent-cli schema` | JSON tool manifest + format event + exit code |
| `vkagent-cli version` / `help` | info |

Flag umum: `--session <id>`, `--continue`, `--workdir <dir>`, `--model <nama>`, `--max-steps <n>`,
`--ask`, `--yes`, `--json`, `--quiet`, `--verbose`, `--no-save`, `--keep-screen`,
`--no-splash`, `--no-login-screen`.

Saat keluar (`/exit`, `/quit`, `Ctrl+C`, `Ctrl+D`) hanya blok tampilan vkagent-cli yang dihapus
di tempatnya: layar dan riwayat perintah sebelumnya di terminal itu tetap terlihat, lalu muncul
baris petunjuk `vkagent-cli --session <id> continue` untuk melanjutkan sesi yang sama.
Pakai `--keep-screen` kalau transcript-nya mau dibiarkan tampil.

## Format NDJSON (`exec --json`)

Satu event per baris:

```json
{"type":"delta","text":"..."}
{"type":"tool","step":1,"name":"edit_file","args":{...}}
{"type":"tool_result","step":1,"name":"edit_file","ok":true,"output":"OK: app.js diubah"}
{"type":"final","text":"Selesai: ...","steps":3,"usage":{"prompt":10,"completion":5,"total":15}}
```

Exit code: `0` sukses, `1` error/konfigurasi, `2` pemakaian salah, `130` dibatalkan.
Contoh integrasi dari CLI agent lain:

```bash
vkagent-cli exec "perbaiki bug di src/api.mjs lalu jalankan test" --json --workdir /srv/proyek
echo "perbaiki bug di src/api.mjs" | vkagent-cli exec --json --workdir /srv/proyek
```

## Config (`~/.vkagent-cli/config.json`, mode 600)

```json
{
  "baseUrl": "https://gateway-anda/v1",
  "siteUrl": "https://vkagent-ai.vieni.my.id",
  "cliToken": "vk_live_***",
  "cliTokenExpiresAt": "2027-01-26T10:00:00.000Z",
  "account": "tirta",
  "cred": "vk_live_***",
  "model": "op/gpt-6.3-astra",
  "temperature": 0.5,
  "maxSteps": 24,
  "timeoutMs": 180000,
  "workdir": "/srv/proyek",
  "allowBash": true,
  "policy": "auto"
}
```

Env override: `VKAGENT_CLI_BASE_URL`, `VKAGENT_CLI_CRED`, `VKAGENT_CLI_MODEL`,
`VKAGENT_CLI_WORKDIR`, `VKAGENT_CLI_SITE`, `VKAGENT_CLI_TOKEN`, `VKAGENT_CLI_HOME`,
`VKAGENT_CLI_CONFIG`.

## Keamanan

- Config mode 600, kredensial & token login dimasking di `config show`, `doctor`, `whoami`.
- Wajib login akun: `run/exec/repl/doctor` diblokir sebelum ada token; token bisa dicabut
  kapan saja (logout / halaman Akun).
- Semua path tool dibatasi di dalam `workdir`; path di-resolve symlink-nya (`realpath`)
  dan ditolak bila mengarah keluar workdir, termasuk target tulis yang berupa symlink.
- File kredensial ditolak di semua tool (`read_file`, `write_file`, `edit_file`, `grep`,
  `list_dir`): `.ssh`, `authorized_keys`, `credentials.txt`, `.env` (kecuali `.env.example`/
  `.env.sample`/`.env.template`).
- Perintah `bash` diblokir: `sudo`, `shutdown`/`reboot`, `mkfs`, `dd if=`, `rm -rf /`,
  akses `.ssh`, `authorized_keys`, `credentials.txt`, `.env` (termasuk `cat .env` berspasi/kutip).
- Prompt `exec`/`run` boleh dikirim lewat stdin non-TTY (`echo "..." | vkagent-cli exec --json`);
  stdin kosong => pesan pemakaian + exit 2.
- `policy: ask` minta izin tiap tool; tanpa TTY tool otomatis ditolak.

## Uninstall (copot) per perangkat

Tiga langkah: cabut token → hapus data lokal → copot paket npm. Perintah `uninstall`
mengerjakan ketiganya (langkah paket npm dengan `--purge`).

```bash
vkagent-cli uninstall              # TTY: minta konfirmasi y/N
vkagent-cli uninstall --yes --purge   # non-TTY/otomatis: cabut token + hapus data + copot paket global
vkagent-cli uninstall --yes --keep-data  # hanya cabut token di server, config tetap ada
```

| Perangkat | Perintah | Data lokal yang dihapus |
| :--- | :--- | :--- |
| Linux / macOS | `vkagent-cli uninstall --yes --purge` | `~/.vkagent-cli/` (config + sesi) |
| Windows (PowerShell) | `vkagent-cli uninstall --yes --purge` | `%USERPROFILE%\.vkagent-cli\` |
| Perangkat hilang | tidak perlu akses perangkat | cabut token di halaman Akun situs (`/account`) |

Manual (kalau `uninstall` tidak bisa jalan):

```bash
vkagent-cli logout                 # cabut token di server
npm uninstall -g vkagent-cli       # copot paket global
rm -rf ~/.vkagent-cli              # hapus config + sesi  (Windows: Remove-Item -Recurse -Force "$env:USERPROFILE\.vkagent-cli")
which vkagent-cli                  # pastikan sudah tidak ada
```

Di non-TTY, `uninstall` tanpa `--yes` ditolak dengan exit code 2 (tidak menghapus apa pun).
Sisa yang perlu dicek: `~/.vkagent-cli` dan baris `VKAGENT_CLI_*` di `~/.bashrc`/`~/.profile`.

## Uji

```bash
npm test     # test/run.mjs (mock upstream: init, doctor, run, exec --json, sessions, schema,
             # policy ask, regresi keamanan) + test/login.mjs (device flow: login, whoami,
             # logout, blokir sebelum login, ditolak/kedaluwarsa)
             # + test/update.mjs (cek versi, sha256, pasang v9.9.9 palsu, sudah terbaru)
             # + test/tui.mjs (termasuk frame layar login in-terminal v1.2.9)
```

Status terakhir: **SEMUA UJI LULUS** — `test/run.mjs` 14 blok (16 panggilan upstream tiruan,
termasuk blok 9 `uninstall`: tanpa `--yes` ditolak exit 2, `--keep-data` hanya cabut token,
`--yes` hapus config + sesi) dan `test/login.mjs` 8 blok alur login.
Uji independen QA (`workspace/06-reports/qa/2026-12-25-uji-vkagent-cli.mjs`): 38/38 HIJAU.

## Publikasi npm (belum dijalankan, butuh akun)

```bash
npm login
npm publish --access public
```

Tanpa publish pun bisa dipasang dari server ini: `npm install -g ./vkagent-cli-1.2.0.tgz`.
