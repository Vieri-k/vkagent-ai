import readline from "node:readline";
import { runAgent } from "./agent.mjs";
import { cleanHistory, latestSession, newSessionId, saveSession } from "./session.mjs";

const HELP = `Perintah dalam REPL:
  /help              tampilkan bantuan ini
  /cwd [path]        lihat / ganti direktori kerja sesi
  /model [nama|no]   lihat / ganti model (nama atau nomor urut daftar)
  /model refresh     ambil ulang daftar model dari web VK Agent
  /clear             reset riwayat percakapan (sesi baru)
  /session           info sesi yang sedang berjalan
  /exit  atau Ctrl+D keluar
`;

function lineApprover(rl) {
  return ({ name, args }) =>
    new Promise((resolve) => {
      const preview = JSON.stringify(args).slice(0, 200);
      rl.question(`? izinkan ${name} ${preview} [y/N] `, (ans) => resolve(/^y(es)?$/i.test(ans.trim())));
    });
}

export async function startRepl({ cfg, resume = null, policy }) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "vkagent-cli> " });
  let session = resume || {
    id: newSessionId(),
    workdir: cfg.workdir,
    model: cfg.model,
    createdAt: new Date().toISOString(),
    messages: [],
  };
  if (resume) console.log(`Melanjutkan sesi ${session.id} (${cleanHistory(session.messages).length} pesan).`);
  else console.log(`Sesi baru ${session.id} di ${cfg.workdir}. Ketik /help untuk perintah.`);

  const approve = policy === "ask" ? lineApprover(rl) : undefined;
  let running = false;

  const handle = async (line) => {
    const text = line.trim();
    if (!text) return;
    if (text === "/exit" || text === "/quit") {
      rl.close();
      return;
    }
    if (text === "/help") {
      console.log(HELP);
      return;
    }
    if (text === "/clear") {
      session = { ...session, id: newSessionId(), messages: [], createdAt: new Date().toISOString() };
      console.log("Riwayat dibersihkan. Sesi baru: " + session.id);
      return;
    }
    if (text === "/session") {
      console.log(JSON.stringify({ id: session.id, workdir: cfg.workdir, model: cfg.model, pesan: session.messages.length }, null, 2));
      return;
    }
    if (text.startsWith("/cwd")) {
      const next = text.slice(4).trim();
      if (next) cfg.workdir = next.startsWith("/") ? next : `${cfg.workdir}/${next}`.replace(/\/+$/, "");
      console.log("cwd: " + cfg.workdir);
      return;
    }
    if (text.startsWith("/model")) {
      const next = text.slice(6).trim();
      if (next === "refresh" || next === "sync") {
        try {
          const [{ fetchCliConfig }, { saveConfig, loadConfig }] = await Promise.all([
            import("./auth.mjs"),
            import("./config.mjs"),
          ]);
          const res = await fetchCliConfig({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
          if (!res.ok) {
            console.log("Gagal ambil daftar model: " + (res.error || "tidak diketahui"));
            return;
          }
          const names = res.models.map((m) => m.model);
          const keep = names.includes(cfg.model) ? cfg.model : names.includes(res.model) ? res.model : names[0] || cfg.model;
          await saveConfig({ baseUrl: res.baseUrl || cfg.baseUrl, cred: res.cred || cfg.cred, models: res.models, model: keep });
          const fresh = await loadConfig();
          Object.assign(cfg, {
            baseUrl: fresh.baseUrl,
            cred: fresh.cred,
            model: fresh.model,
            models: fresh.models,
          });
          console.log(`Model dari web: ${fresh.models.length} tersedia, aktif ${fresh.model}`);
        } catch (err) {
          console.log("Gagal ambil daftar model: " + err.message);
        }
        return;
      }
      const list = Array.isArray(cfg.models) ? cfg.models : [];
      if (!next) {
        if (list.length > 1) {
          console.log("model aktif:");
          list.forEach((m, i) => {
            const label = m.name && m.name !== m.model ? `${m.name} (${m.model})` : m.model;
            console.log(`  ${m.model === cfg.model ? "*" : " "} ${i + 1}. ${label}`);
          });
        }
        console.log("model: " + cfg.model);
        return;
      }
      const byIndex = /^\d+$/.test(next) ? list[Number(next) - 1] : null;
      const hit = byIndex || list.find((m) => m.model === next || m.name === next);
      if (hit) {
        cfg.model = hit.model;
        if (hit.baseUrl) cfg.baseUrl = hit.baseUrl;
        if (hit.cred) cfg.cred = hit.cred;
      } else cfg.model = next;
      // Pilihan model disimpan ke config.json supaya tidak kembali ke default web saat CLI dibuka lagi.
      try {
        const { saveConfig } = await import("./config.mjs");
        await saveConfig({ model: cfg.model, baseUrl: cfg.baseUrl, cred: cfg.cred });
      } catch (err) {
        console.log("model: " + cfg.model + " (gagal simpan ke config: " + err.message + ")");
        return;
      }
      console.log("model: " + cfg.model + " (tersimpan)");
      return;
    }
    if (text.startsWith("/")) {
      console.log("Perintah tidak dikenal. Ketik /help.");
      return;
    }

    running = true;
    let streamed = false;
    try {
      const result = await runAgent({
        prompt: text,
        cfg,
        history: cleanHistory(session.messages),
        approve,
        onEvent: (ev) => {
          if (ev.type === "delta") {
            process.stdout.write(ev.text);
            streamed = true;
          } else if (ev.type === "assistant" && !streamed && ev.text) {
            /* sudah ditangani event final */
          } else if (ev.type === "tool") {
            if (streamed) process.stdout.write("\n");
            streamed = false;
            console.log(`  [${ev.step}] ${ev.name} ${JSON.stringify(ev.args).slice(0, 160)}`);
          } else if (ev.type === "tool_result") {
            console.log(`        → ${ev.output.replace(/\n/g, " ").slice(0, 160)}`);
          }
        },
      });
      if (streamed) process.stdout.write("\n");
      session = {
        ...session,
        workdir: cfg.workdir,
        model: cfg.model,
        title: session.title || text.slice(0, 80),
        messages: result.messages,
      };
      await saveSession(session).catch(() => {});
      console.log(`  (${result.steps} langkah, ${result.usage.total} token)`);
    } catch (err) {
      if (streamed) process.stdout.write("\n");
      console.error("error: " + err.message);
    } finally {
      running = false;
    }
  };

  if (resume) {
    const latest = await latestSession(cfg.workdir).catch(() => null);
    if (!latest && !resume.messages) console.log("(sesi terakhir tidak ditemukan, mulai bersih)");
  }

  rl.prompt();
  for await (const line of rl) {
    if (running) continue;
    await handle(line);
    if (!rl.closed) rl.prompt();
  }
  if (session.messages.length) await saveSession(session).catch(() => {});
}
