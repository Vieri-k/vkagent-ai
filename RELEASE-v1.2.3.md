# vkagent-cli v1.2.3 — ketik `/` langsung muncul daftar perintah

Permintaan Pak Vieri: begitu menekan `/` di kotak input, muncul daftar menu yang tersedia
(model, help, dan lainnya) — tidak perlu hafal.

- **Menu slash otomatis**: ketik `/` di kotak input TUI, daftar perintah muncul di atas kotak
  input lengkap dengan deskripsi singkat (`/help`, `/model`, `/cwd`, `/session`, `/clear`,
  `/exit`, `/quit`). Mengetik huruf berikutnya menyaring daftar (`/m` → `/model`).
- **Navigasi**: panah atas/bawah memindah sorotan (▸), `Tab` mengisi kotak input, `Enter`
  memilih perintah yang disorot (Enter sekali lagi menjalankan; kalau sudah diketik persis,
  sekali Enter langsung jalan), `Esc` menutup menu tanpa menghapus ketikan.
- **Mode `--plain`**: `/` + Enter menampilkan daftar perintah yang sama.
- `/compact` dan `/expand` (belum pernah ada handler-nya) dikeluarkan dari daftar saran.

Bukti uji: `npm test` hijau (26 test TUI termasuk 6 test baru menu slash), plus uji di PTY
nyata: ketik `/` → daftar menu tampil; panah bawah → `▸ /model`; Tab → `/model ` masuk kotak
input dan menu tertutup; Enter dua kali pada `/` → `/help` terisi lalu bantuan tampil.

Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.3.tgz`.
