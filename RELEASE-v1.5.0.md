# vkagent-ai v1.5.0 — P1 tools & skills (skills, memory, read_image, ringkasan konteks)

Lanjutan P1 rencana tools & skills vkagent-ai setara Hermes Agent
(`workspace/06-reports/developer/2026-12-28-rencana-tools-skills-vkagent-ai-setara-hermes.md`
bagian 3 P1 butir 5–8 + bagian 5 keamanan). Basis 1.4.0.

## Yang berubah

1. **Skills** (`src/skills.mjs`): `SKILL.md` dimuat dari
   `~/.vkagent-ai/skills/<nama>/SKILL.md` dan `<workdir>/.vkagent-ai/skills/<nama>/SKILL.md`
   (skill proyek menimpa skill global bernama sama). Daftar ringkas (nama + deskripsi dari
   frontmatter, fallback baris pertama) masuk system prompt; isi lengkap dimuat on-demand
   lewat tool `skill` (`action=list` / `action=read`, `name=<nama>`).
   Guard: nama dengan `/`, `\`, `..`, diawali titik, atau nama kredensial (`DENY`/
   `SENSITIVE_NAMES` seperti `.env`, `credentials.txt`, `authorized_keys`, `.ssh`, `id_rsa`)
   ditolak; symlink keluar folder skill ditolak; `SKILL.md` maks 512 KB, isi dipotong 24 KB.
2. **Memory** (`src/memory.mjs`): fakta proyek/preferensi user di `~/.vkagent-ai/memory/*.md`.
   Tool `memory_save` (`name`, `content`, `mode: append|replace`, anti-duplikat, file maks
   64 KB), `memory_list`, `memory_read`. Ringkasan semua memori digabung dan dipotong maks
   **2 KB** lalu disuntik ke system prompt (ringkasan, bukan dump). Guard nama sama dengan skills.
3. **`read_image`** (`src/tools.mjs`): baca PNG/JPEG di dalam workdir, MIME dideteksi dari
   magic bytes, dikirim ke model sebagai `image_url` base64 (pesan user setelah hasil tool).
   Batas ukuran 2 MB (`MAX_IMAGE_BYTES`), hanya PNG/JPEG, path lewat guard workdir + symlink +
   kredensial. `config set vision false` menonaktifkan tool dengan pesan jelas. Base64 tidak
   dicetak ke output teks tool dan gambar tidak ikut disimpan ke `session.json`.
4. **Ringkasan konteks otomatis** (`src/agent.mjs`): kalau riwayat sesi > `summaryThreshold`
   pesan (config baru, default 40), riwayat diringkas lewat LLM (fallback lokal bila gagal)
   menjadi 1 pesan `[Ringkasan riwayat sesi sebelumnya]`; field `summary` ikut tersimpan di
   `session.json` (semua jalur: `run`/`exec`, REPL TUI, mode plain).
5. **Config** baru: `vision` (default `true`), `summaryThreshold` (default `40`) — tampil di
   `config show`. Label TUI untuk tool baru (`src/tui.mjs`).
6. `SYSTEM_PROMPT` menyebut tool baru; guard lama (path terkunci workdir, symlink, `.env`,
   `DENY` bash, policy ask) dipertahankan.

## Uji

`npm test` — semua lulus:
- `test/run.mjs` 19 blok, 38 panggilan upstream tiruan (termasuk baris baru: skills, memory,
  read_image, ringkasan konteks otomatis + guard keamanannya)
- `test/login.mjs` 14 uji · `test/update.mjs` 6 lulus · `test/tui.mjs` 35 uji

Paket: `vkagent-ai-1.5.0.tgz` (`npm pack`).
