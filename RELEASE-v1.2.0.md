# vkagent-cli v1.2.0 — tampilan terminal dirombak total

- **Loading screen** saat `vkagent-cli` dibuka: logo VKAGENT-CLI + bar progres + langkah nyata
  (konfigurasi → akun → model aktif → direktori kerja → menyiapkan terminal), lalu masuk terminal.
- **TUI layar penuh**: transcript yang bisa dilipat, garis pemisah indigo, kotak input dengan
  placeholder, dan status bar model + sesi di baris paling bawah.
- Blok `Thought · ctrl+t to expand`, baris tool `✓ Ran <perintah> · 1.2s · 42 lines`,
  galat merah `Error: ... ×N`.
- Tombol: `Ctrl+T` buka/lipat, `PgUp`/`PgDn` gulir, `Esc` ke bawah / batalkan, `↑`/`↓` riwayat,
  `Tab` lengkapi slash, `Ctrl+C` batalkan/keluar, `Ctrl+D` keluar.
- `--no-splash` / `VKAGENT_CLI_SPLASH_MS=0` untuk langsung masuk; `VKAGENT_CLI_PLAIN=1` untuk
  mode baris-per-baris lama (non-TTY otomatis plain).

Pasang: `npm install -g ./vkagent-cli-1.2.0.tgz` atau `vkagent-cli update --auto`.
