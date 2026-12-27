# Changelog

Semua perubahan penting paket `vkagent-cli`.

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
