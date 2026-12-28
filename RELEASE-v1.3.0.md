# vkagent-ai v1.3.0 — rebranding penuh dari vkagent-cli

Permintaan Pak Vieri: semua komponen di-rebrand dari `vkagent-cli` jadi `vkagent-ai`,
mulai dari web, CLI, dan dokumen.

Yang berubah di paket CLI:

1. Nama paket npm: `vkagent-cli` -> `vkagent-ai`; berkas rilis `vkagent-ai-1.3.0.tgz`.
2. Perintah terminal: `vkagent-ai` (semua teks bantuan, pesan error, banner splash, prompt REPL).
   Perintah lama `vkagent-cli` tetap dipasang sebagai alias agar instalasi lama tidak putus.
3. Folder konfigurasi: `~/.vkagent-ai` (config + sesi). Bila `~/.vkagent-cli` masih ada dan
   `~/.vkagent-ai` belum ada, isinya dipindahkan otomatis sekali saat pertama jalan.
4. Env var: `VKAGENT_AI_*` (HOME, CONFIG, BASE_URL, CRED, MODEL, WORKDIR, SITE, TOKEN,
   SESSION_WATCH_MS, PLAIN, ALT_SCREEN, KEEP_SCREEN, NO_SPLASH, SPLASH_MS). Env lama
   `VKAGENT_CLI_*` tetap dihormati.
5. User-agent/device name default ke situs: `vkagent-ai`.
6. Versi paket 1.3.0.

Uji: `npm test` (run 25, login 14, update 6, TUI 35) semua lulus.
