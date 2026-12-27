# vkagent-cli v1.1.1

Coding agent terminal (OpenAI-compatible) untuk agen CLI. Node >= 20, **nol dependensi**.

## Aset rilis
- `vkagent-cli-1.1.1.tgz` — paket npm siap pasang (`npm install -g ./vkagent-cli-1.1.1.tgz`).
- `scripts/install-server-kosong.sh` — installer server Linux kosong.

## Sorotan
- Login akun wajib (device flow) + `doctor --ping`.
- REPL interaktif dengan slash command.
- Tool ngoding: `bash`, `read_file`, `write_file`, `edit_file`, `grep`, `list_dir`.
- Streaming SSE keluar, sesi tersimpan, mode headless NDJSON (`exec --json` + `schema`).
- Kebijakan izin `policy: auto|ask`.

## Pasang cepat
```bash
npm install -g ./vkagent-cli-1.1.1.tgz
vkagent-cli login --site <url-situs-akun> --base-url <url-gateway>/v1 --model op/gpt-6.3-astra --workdir /srv/proyek
vkagent-cli doctor --ping
```

Panduan lengkap: `workspace/06-reports/developer/2026-12-27-panduan-instalasi-vkagent-cli-server-kosong.md`.
