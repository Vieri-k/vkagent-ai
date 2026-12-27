# vkagent-cli v1.1.3

Coding agent terminal (OpenAI-compatible) untuk agen CLI. Node >= 20, **nol dependensi**.

## Sorotan
- **Auto-update**: tidak perlu unduh `.tgz` manual lagi.
  - `vkagent-cli update` — cek versi terbaru di situs, unduh, pasang sendiri (konfirmasi dulu).
  - `vkagent-cli update --auto` — pasang tanpa tanya (skrip/otomatis).
  - `vkagent-cli update --check` — lapor ada versi baru atau tidak.
  - `vkagent-cli config set autoUpdate true` — tiap ada rilis baru langsung dipasang di latar belakang.
- Cek versi otomatis di latar belakang tiap perintah (cache harian 24 jam, tidak menahan perintah):
  `vkagent-cli: versi baru vX tersedia ... Jalankan: vkagent-cli update`.
  Matikan dengan `VKAGENT_CLI_NO_UPDATE_CHECK=1`.
- Endpoint rilis di situs: `GET /api/cli/latest` + `GET /cli/vkagent-cli-<versi>.tgz` (sha256 diverifikasi).
- Pemasangan: `npm install -g` -> self-replace folder paket -> `sudo npm install -g`.

## Aset rilis
- `vkagent-cli-1.1.3.tgz` — paket npm siap pasang (`npm install -g ./vkagent-cli-1.1.3.tgz`).
- `scripts/install-server-kosong.sh` — installer server Linux kosong.

## Pasang cepat
```bash
npm install -g ./vkagent-cli-1.1.3.tgz
vkagent-cli login        # default https://vkagent-ai.vieni.my.id
vkagent-cli update       # cek + pasang versi terbaru
```
