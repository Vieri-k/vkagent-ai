# Changelog

Semua perubahan penting paket `vkagent-cli`.

## [1.1.1] — 2026-12-27

- Login akun wajib (device flow) sebelum CLI bisa dipakai: `vkagent-cli login`.
- REPL interaktif dengan slash command (`/help`, `/cwd`, `/model`, `/clear`, `/session`).
- Tool ngoding: `bash`, `read_file`, `write_file`, `edit_file`, `grep`, `list_dir`.
- Mode headless NDJSON (`exec --json`, `schema`) untuk dikendalikan agen CLI lain.
- Kebijakan izin: `policy: auto` (default) atau `ask` (di non-TTY ditolak).
- Streaming SSE keluar + penyimpanan sesi di `~/.vkagent-cli/sessions/<id>.json`.
- Paket `.tgz` disertakan di repo: `vkagent-cli-1.1.1.tgz` (instalasi offline/server kosong).
- Skrip installer server kosong: `scripts/install-server-kosong.sh`.
