# vkagent-cli v1.2.5 — layar bersih setelah /exit

Permintaan Pak Vieri: setelah `/exit`, terminal yang dipakai vkagent-cli bersih lagi —
tidak ada bekas tampilan CLI, hanya terminal asal.

- Di mode TUI inline, `unmount()` sekarang menulis `ESC[0m ESC[?25h ESC[2J ESC[3J ESC[H`:
  blok TUI dibuang, layar + scrollback dibersihkan, kursor ditampilkan lagi.
- Baris "Sesi … tersimpan · sampai jumpa." tidak lagi dicetak saat layar dibersihkan,
  jadi tidak ada sisa teks vkagent-cli setelah keluar (sesi tetap tersimpan ke disk).
- Jalur keluarlya sama semua: `/exit`, `/quit`, `Ctrl+C`, `Ctrl+D`, error TUI.
- Mode `--plain` (TTY) ikut dibersihkan; mode `--alt-screen` sudah bersih sejak awal
  karena keluar dari layar alternatif.
- Flag baru `--keep-screen` / `VKAGENT_CLI_KEEP_SCREEN=1` untuk perilaku lama.

Bukti uji: `npm test` hijau — run/login/update seperti sebelumnya, `test/tui.mjs` 28
(2 assertion baru: `stop()` menulis 2J+3J, dan `--keep-screen` tidak menghapus).
Uji pty nyata (mock LLM, `/exit`): output terakhir setelah keluar hanya
`\x1b[0m\x1b[?25h\x1b[2J\x1b[3J\x1b[H` — tidak ada teks yang tercetak sesudahnya.

Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.5.tgz`.
