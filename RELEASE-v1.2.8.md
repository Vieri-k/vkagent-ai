# vkagent-cli v1.2.8 — uninstall --purge tidak mentok EACCES

Laporan Pak Vieri (28 Des 2026): `vkagent-cli uninstall --yes --purge` di VM Ubuntu mencabut token
dan menghapus data lokal, tetapi langkah `npm uninstall -g vkagent-cli` gagal EACCES saat rename
`/usr/lib/node_modules/vkagent-cli` (folder milik root), lalu pesan hanya menyuruh mengulang perintah yang sama.

- Kini kegagalan izin dikenali: bila TTY, CLI mencoba `sudo npm uninstall -g vkagent-cli`;
  di non-TTY pesan menjelaskan sebabnya dan memberi perintah tepat.
- Fallback bila sudo pun tersisa: `sudo rm -rf <npm root -g>/vkagent-cli <npm prefix -g>/bin/vkagent-cli`
  lalu `which vkagent-cli`.
- Tanpa `--purge`, langkah terakhir mengingatkan varian `sudo`.
- Uji: `npm test` hijau; kasus npm palsu EACCES -> exit 1 dengan pesan sudo + hapus manual.

Pasang: `vkagent-cli update` atau `npm install -g ./vkagent-cli-1.2.8.tgz`.
