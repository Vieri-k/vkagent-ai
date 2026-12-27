# vkagent-cli v1.1.4

Coding agent terminal (OpenAI-compatible) untuk agen CLI. Node >= 20, **nol dependensi**.

## Sorotan
- **Pengaturan model dipusatkan di web VK Agent v2.0** (menu *Configuration → Model*).
  Setelah `vkagent-cli login` berhasil, CLI menarik `baseUrl` + daftar model aktif dari
  `GET /api/cli/config` di situs akun lalu menyimpannya ke `config.json`.
  Tidak ada lagi langkah manual `config set baseUrl ...` / `config set model ...`.
- `/model` di REPL langsung menampilkan daftar model sesuai pengaturan web:
  - `/model` — lihat daftar + model aktif
  - `/model <nama>` — ganti model
  - `/model refresh` — tarik ulang daftar dari web tanpa keluar REPL
- Perintah baru `vkagent-cli config sync` untuk menarik ulang pengaturan model kapan saja.
- `run` / `exec` / `continue` / REPL otomatis mencoba sinkron kalau konfigurasi belum lengkap,
  jadi CLI tidak lagi mentok di pesan "belum lengkap".
- Panel web kosong (belum ada model aktif) → pesan jelas: atur di *Configuration → Model*.
- Sisi situs: endpoint `GET /api/cli/config` (wajib token login CLI) membaca pengaturan dari
  panel model hq-chat (`127.0.0.1:3100`) — satu sumber kebenaran.

## Aset rilis
- `vkagent-cli-1.1.4.tgz` — paket npm siap pasang (`npm install -g ./vkagent-cli-1.1.4.tgz`).

## Pasang cepat
```bash
npm install -g ./vkagent-cli-1.1.4.tgz
vkagent-cli login        # setelah Setujui, model langsung tersinkron dari web
vkagent-cli doctor --ping
```
