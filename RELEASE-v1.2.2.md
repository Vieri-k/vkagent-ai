# vkagent-cli v1.2.2 — layar hitam diperbaiki dari akarnya

Laporan Pak Vieri: setelah 1.2.1 dipasang, layar masih hitam **setelah terminal diklik**.
Penyebabnya bukan jalur keluar proses, tapi **layar alternatif** itu sendiri. 1.2.2 berhenti
memakainya.

- **TUI tidak lagi memakai alternate screen (`\x1b[?1049h`).** Sejak 1.2.2 semua gambar TUI
  ditulis di **layar utama** sebagai satu blok yang digambar ulang di tempat (naik `\x1b[NA`
  lalu `\x1b[2K` tiap baris). Klik mouse, scroll, resize, atau sesi SSH yang putus tidak bisa
  lagi menampilkan buffer kosong — tidak ada buffer kedua untuk "hilang".
- **Urutan mouse & focus dibuang** (`ESC [ < … M/m`, `ESC [ M`, `ESC [ I`, `ESC [ O`). Dulu
  klik terbaca sebagai `Esc` + teks `<0;20;6M` yang masuk ke kotak input.
- **Resize menggambar ulang** dari layar bersih, tidak menyisakan blok lama.
- **Transcript tetap terlihat** setelah CLI ditutup (dulu hilang bersama layar alternatif).
- `--alt-screen` / `VKAGENT_CLI_ALT_SCREEN=1` hanya kalau memang mau layar alternatif;
  `--plain`, `VKAGENT_CLI_PLAIN=1`, `TERM=dumb` tetap mode baris-per-baris.
- Loading screen ikut pindah ke layar utama dan dihapus bersih sebelum TUI masuk.
- `vkagent-cli doctor` baris `terminal` menyebut mode yang dipakai
  ("di layar utama, tanpa alternate screen").

Bukti uji (dijalankan di PTY nyata, paket 1.2.2 dari server):
klik mouse di tengah TUI → layar tetap terisi; klik lalu ketik → kotak input bersih (`│ ▌ halo`);
prompt dikirim → Thought + `✓ Ran …` tampil; resize mendadak → layar digambar ulang;
keluar → kursor tampil lagi; **0** `?1049h` sepanjang sesi. `npm test` 44/44 hijau.

Pasang: `vkagent-cli update` (server sudah melayani 1.2.2) atau `npm install -g ./vkagent-cli-1.2.2.tgz`.
