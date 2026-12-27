# vkagent-cli v1.2.1 — layar hitam diobati

Perbaikan setelah laporan "running vkagent-cli tidak keluar apa-apa, layar hitam":

- Terminal **selalu dipulihkan** saat proses berhenti jalur mana pun (error tak tertangani,
  `SIGINT`, `SIGTERM`, `SIGHUP`, `exit`): layar alternatif ditutup, kursor ditampilkan lagi.
  Sebelumnya, proses yang mati saat TUI aktif meninggalkan terminal hitam tanpa prompt.
- Loading screen **keluar** dari layar alternatif sebelum TUI masuk (dulu masuk dua kali
  `\x1b[?1049h`; di sebagian terminal itu mengosongkan layar).
- TUI gagal (terminal tidak mendukung layar penuh) → otomatis lanjut ke mode baris-per-baris
  + pesan penyebab, jadi CLI tetap bisa dipakai.
- Flag `--plain` (sama dengan `VKAGENT_CLI_PLAIN=1`); `TERM=dumb` mematikan splash + TUI.
- `vkagent-cli doctor` menambah baris **terminal** (TTY, `TERM`, ukuran, mode tampilan).

Kalau layar hitam terlanjur terjadi di sesi sekarang, pulihkan dulu terminalnya:

```bash
stty sane; printf '\033[0m\033[?25h\033[?1049l'; reset
```

Pasang: `npm install -g ./vkagent-cli-1.2.1.tgz` atau `vkagent-cli update`.
