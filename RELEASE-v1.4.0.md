# vkagent-ai v1.4.0 — P0 tools & skills (AGENTS.md, glob, todo, web, paralel)

Permintaan Pak Vieri: mulai P0 rencana tools & skills vkagent-ai setara Hermes Agent
(`workspace/06-reports/developer/2026-12-28-rencana-tools-skills-vkagent-ai-setara-hermes.md`
bagian 3 P0 + bagian 5 keamanan). Basis 1.3.0.

## Yang berubah

1. **AGENTS.md otomatis** (`src/agent.mjs`): dibaca dari workdir bila ada, disisipkan ke
   system prompt di bawah aturan dasar. Ukuran dibatasi 8 KB (`AGENTS_MD_LIMIT`), sisanya
   dipotong dengan penanda. System prompt dasar tetap dipakai.
2. **Tool `glob`** (`src/tools.mjs`): pola file (`**/*.js`, `*.md`, `{a,b}`), menghormati
   `.gitignore` sederhana (komentar, `dir/`, `*.ext`, pola ber-anchor), tetap melewati
   `DENY`/`SENSITIVE_NAMES` (`SKIP_DIRS` seperti `node_modules`/`.git`).
3. **Tool `todo`**: `add`/`toggle`/`list`, disimpan di field `todos` pada
   `~/.vkagent-ai/sessions/<id>.json` dan dilanjutkan di sesi berikutnya
   (`bin/vkagent-ai.mjs`, `src/repl.mjs`).
4. **Tool `web_fetch`**: hanya `http`/`https`, alamat internal ditolak (`localhost`,
   `127.x`, `10.x`, `172.16-31.x`, `192.168.x`, `169.254.x`, `::1`, cek DNS `lookup` dan
   redirect), timeout, maks. 4 redirect, HTML distrip jadi teks, hasil dipotong ~20 KB.
5. **Tool `web_search`**: provider default `tavily` (`searchProvider`, `searchEndpoint`,
   `searchApiKey` di config; env `VKAGENT_AI_SEARCH_API_KEY`). Key dimasking di
   `config show` dan tidak pernah dikirim ke prompt, log, atau output tool. Tanpa key,
   tool mengembalikan pesan jelas bahwa `web_search` nonaktif.
   Catatan: webapp vkagent-ai saat ini belum punya endpoint/provider pencarian sendiri,
   jadi field config baru dipakai dan siap diisi key dari web/pengaturan.
6. **Eksekusi paralel** (`src/agent.mjs`): panggilan tool dalam satu langkah dijalankan
   `Promise.all` setelah `approve` dipanggil berurutan; pesan tool disusun urut sesuai
   `tool_call_id`.
7. **SYSTEM_PROMPT** menyebut tool baru; guard lama (path terkunci workdir, symlink, `.env`,
   `DENY` bash, policy ask) dipertahankan.
8. Label TUI untuk tool baru (`src/tui.mjs`).

## Uji

`npm test` — semua lulus: `test/run.mjs` (termasuk test baru AGENTS.md, paralel,
todo + session.json, glob + .gitignore, web_fetch internal, web_search nonaktif/key), `test/login.mjs`, `test/update.mjs`, `test/tui.mjs`.
