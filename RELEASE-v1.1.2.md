# vkagent-cli v1.1.2

Coding agent terminal (OpenAI-compatible) untuk agen CLI. Node >= 20, **nol dependensi**.

## Aset rilis
- `vkagent-cli-1.1.2.tgz` — paket npm siap pasang (`npm install -g ./vkagent-cli-1.1.2.tgz`).
- `scripts/install-server-kosong.sh` — installer server Linux kosong.

## Sorotan
- `vkagent-cli login` **tanpa `--site`**: site login default ke `https://vkagent-ai.vieni.my.id` (situs dev).
- Produksi (domain `.id`/`.com`) tinggal timpa: `--site <url>`, env `VKAGENT_CLI_SITE`, atau `config set siteUrl`.
- Login akun wajib (device flow) + `doctor --ping`, `whoami`, `logout`.
- REPL interaktif dengan slash command, tool ngoding, mode headless NDJSON (`exec --json` + `schema`).

## Pasang cepat
```bash
npm install -g ./vkagent-cli-1.1.2.tgz
vkagent-cli login                       # default https://vkagent-ai.vieni.my.id
vkagent-cli config set baseUrl <url-gateway>/v1
vkagent-cli config set model op/gpt-6.3-astra
vkagent-cli doctor --ping
```
