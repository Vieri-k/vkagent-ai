# vkagent-cli v1.2.6 — keluar tanpa menghapus riwayat terminal

Koreksi permintaan Pak Vieri atas v1.2.5: terminal TIDAK di-clear seperti `clear`.

- `unmount()` di mode TUI inline sekarang memanggil `clear()`: hanya blok vkagent-cli yang
  dihapus di tempatnya (`\x1b[NA` + `\x1b[2K` per baris), tanpa `ESC[2J` / `ESC[3J`.
  Riwayat perintah dan output sebelumnya di terminal server tetap terlihat utuh.
- Setelah keluar dicetak satu baris petunjuk di posisi baris teratas bekas blok TUI:
  `Sesi <id> tersimpan. Untuk melanjutkan sesi ini, jalankan: vkagent-cli --session <id> continue`
- Mode `--plain` (TTY) tidak menulis pembersih layar apa pun; petunjuk lanjut sesi juga dicetak.
- `--keep-screen` / `VKAGENT_CLI_KEEP_SCREEN=1` tetap mempertahankan transcript.
- Semua jalur keluar sama: `/exit`, `/quit`, `Ctrl+C`, `Ctrl+D`, error TUI.

Bukti uji: `npm test` hijau — `test/tui.mjs` 29 (assertion baru: `stop()` hanya menulis `2K`
tanpa `2J`/`3J` + `resumeHintLine`). Uji pty nyata (mock LLM, `repl`, `/exit`, ada baris
`RIWAYAT-SERVER-SEBELUMNYA` dicetak sebelum CLI): keluaran keluar tanpa `2J`/`3J`, diakhiri
`...\x1b[23A Sesi 20261228-... tersimpan. Untuk melanjutkan sesi ini, jalankan: vkagent-cli --session ... continue`.

Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.6.tgz`.
