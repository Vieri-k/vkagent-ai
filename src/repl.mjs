import readline from "node:readline";
import { runAgent } from "./agent.mjs";
import { checkSession } from "./auth.mjs";
import { saveConfig } from "./config.mjs";
import { cleanHistory, latestSession, newSessionId, saveSession, sessionExists } from "./session.mjs";
import { SLASH_COMMANDS, Tui, labelForTool } from "./tui.mjs";
import { plainLine } from "./theme.mjs";
import { rawRestore } from "./screen.mjs";
import { OUTDATED_CODE } from "./version.mjs";

/** Hapus token akun dari config lokal (dipakai saat sesi ditolak server). */
async function clearLocalToken(cfg) {
  const patch = { cliToken: "", cliTokenExpiresAt: "", account: "" };
  if (cfg.cred === cfg.cliToken) patch.cred = "";
  await saveConfig(patch).catch(() => {});
  cfg.cliToken = "";
  cfg.cliTokenExpiresAt = "";
  cfg.account = "";
  if (patch.cred === "") cfg.cred = "";
}

/**
 * Token bisa dicabut dari halaman web saat sesi TUI masih terbuka. Cek ke server sebelum
 * giliran dikirim: kalau sudah ditolak, hapus token lokal dan minta login ulang.
 * @returns {Promise<string|null>} alasan pencabutan, atau null bila sesi masih sah.
 */
export async function revokedDuringSession(cfg, check = checkSession) {
  const res = await check({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
  if (res.ok) return null;
  await clearLocalToken(cfg);
  return res.reason || "sesi diakhiri di web";
}

/** Keterangan di terminal saat sesi yang sedang dibuka sudah tidak berlaku lagi. */
export function sessionRevokedLine(reason) {
  const why = reason ? ` (${reason})` : "";
  return (
    `Session not found / session not valid${why}. ` +
    "Sesi di terminal ini sudah dihapus atau dicabut di web. " +
    "Silakan login ulang: vkagent-ai login"
  );
}

/** Keterangan saat berkas sesi lokal dihapus (mis. `vkagent-ai sessions rm <id>`). */
export function sessionDeletedLine(id) {
  return `Session not found — sesi ${id} sudah dihapus. Terminal ini tidak bisa dilanjutkan; jalankan vkagent-ai untuk memulai sesi baru.`;
}

/**
 * Pantau sesi selama terminal terbuka. Server dicek berkala (bukan cuma saat enter), jadi
 * sesi yang dihapus/dicabut di web langsung ketahuan walau pengguna diam di prompt.
 * @returns {() => void} fungsi untuk menghentikan pemantau.
 */
export function startSessionWatch(cfg, { onRevoked, intervalMs = 10000, check = checkSession, localCheck } = {}) {
  const ms = Number(intervalMs);
  if (!(ms > 0) || typeof onRevoked !== "function") return () => {};
  let stopped = false;
  let running = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
  };
  const timer = setInterval(async () => {
    if (stopped || running) return;
    running = true;
    try {
      const res = await check({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
      if (stopped) return;
      if (!res.ok) {
        await clearLocalToken(cfg);
        stop();
        onRevoked(res.reason || "sesi diakhiri di web", "server");
        return;
      }
      const local = typeof localCheck === "function" ? await localCheck() : null;
      if (local && !stopped) {
        stop();
        onRevoked(local, "local");
      }
    } catch {
      /* gangguan jaringan sesaat: coba lagi di tik berikutnya */
    } finally {
      running = false;
    }
  }, ms);
  if (typeof timer.unref === "function") timer.unref();
  return stop;
}

/** Baris petunjuk setelah keluar: cara melanjutkan sesi yang sama. */
export function resumeHintLine(sessionId) {
  return `Sesi ${sessionId} tersimpan. Untuk melanjutkan sesi ini, jalankan: vkagent-ai --session ${sessionId} continue`;
}

/** Sesi tanpa percakapan tidak ditulis; jangan cetak petunjuk "tersimpan" untuk itu. */
export function emptySessionLine(sessionId) {
  return `Sesi ${sessionId} kosong (belum ada percakapan), jadi tidak disimpan. Jalankan vkagent-ai lalu kirim satu pesan dulu.`;
}

export function saveFailedLine(sessionId, err) {
  const why = err && err.message ? err.message : String(err || "sebab tidak diketahui");
  return `GAGAL menyimpan sesi ${sessionId}: ${why}. Sesi ini tidak bisa dilanjutkan.`;
}

/**
 * Tulis sesi lalu kembalikan hasilnya, supaya pemanggil tidak pernah mengumumkan
 * "tersimpan" untuk sesi yang gagal ditulis. Bentuk: { saved, reason, error }.
 */
export async function persistSession(session, save = saveSession) {
  if (!session || !Array.isArray(session.messages) || !session.messages.length) {
    return { saved: false, reason: "empty" };
  }
  try {
    await save(session);
    return { saved: true, reason: "saved" };
  } catch (error) {
    return { saved: false, reason: "error", error };
  }
}

const HELP = `Perintah dalam REPL:
  /help              tampilkan bantuan ini
  /cwd [path]        lihat / ganti direktori kerja sesi
  /model [nama|no]   lihat / ganti model (daftar aktif diambil ulang dari web)
  /model refresh     ambil ulang daftar model dari web VK Agent
  /clear             reset riwayat percakapan (sesi baru)
  /session           info sesi yang sedang berjalan
  /exit  atau Ctrl+D keluar

Menu slash:
  Ketik "/" saja -> daftar perintah langsung muncul di atas kotak input.
  Panah atas/bawah pindah pilihan · Tab isi otomatis · Enter jalankan · Esc tutup.

Tombol:
  Ctrl+T   buka/lipat blok Thought & hasil tool terakhir
  PgUp/PgDn  gulir transcript · Esc = kembali ke bawah / batalkan proses
  Ctrl+C   batalkan proses yang jalan, atau keluar saat senggang`;

/** Ubah riwayat sesi tersimpan menjadi entri transcript TUI. */
export function entriesFromHistory(messages = []) {
  const out = [];
  for (const m of messages) {
    if (m.role === "user") out.push({ kind: "user", text: String(m.content || "") });
    else if (m.role === "assistant") {
      if (m.reasoning) out.push({ kind: "thought", text: String(m.reasoning), done: true });
      if (m.content) out.push({ kind: "assistant", text: String(m.content) });
      for (const call of m.tool_calls || []) {
        let args = {};
        try {
          args = JSON.parse(call.function?.arguments || "{}");
        } catch {
          args = {};
        }
        const lbl = labelForTool(call.function?.name, args);
        out.push({ kind: "run", verb: lbl.verb, detail: lbl.detail, ok: true, running: false });
      }
    } else if (m.role === "tool") {
      const last = [...out].reverse().find((e) => e.kind === "run");
      if (last) {
        const text = String(m.content ?? "");
        last.lines = text.split("\n").length;
        last.result = text.slice(0, 4000);
        last.ok = !/^error[:\s]/i.test(text);
      }
    }
  }
  return out;
}

/**
 * Tarik daftar model AKTIF dari panel web VK Agent (Configuration > Model) lalu simpan ke
 * config.json. Dipakai `/model` supaya daftar yang tampil selalu sama dengan web; kalau
 * gagal (offline/token dicabut) pemanggil tetap memakai cache `cfg.models`.
 * @returns {Promise<{ok: boolean, count?: number, model?: string, error?: string}>}
 */
/**
 * Tentukan model + kredensial yang dipakai setelah daftar model disinkron dari web.
 * Pilihan lokal (cfg.model) MENANG selama model itu masih aktif di web; hanya kalau model
 * pilihannya sudah dinonaktifkan di panel web, CLI ikut model aktif di web lalu model pertama.
 */
export function pickModelAfterSync(res, cfg = {}) {
  const models = Array.isArray(res.models) ? res.models : [];
  const names = models.map((m) => m.model).filter(Boolean);
  const chosen =
    [cfg.model, res.model, names[0]].find((n) => n && names.includes(n)) || cfg.model || names[0] || res.model || "";
  const hit = models.find((m) => m.model === chosen) || {};
  return {
    model: chosen,
    baseUrl: hit.baseUrl || res.baseUrl || cfg.baseUrl,
    cred: hit.cred || res.cred || cfg.cred,
  };
}

export async function refreshActiveModels(cfg, { timeoutMs = 4000 } = {}) {
  if (!cfg.siteUrl) return { ok: false, error: "siteUrl kosong" };
  if (!cfg.cliToken) return { ok: false, error: "belum login" };
  const [{ fetchCliConfig }, { loadConfig }] = await Promise.all([import("./auth.mjs"), import("./config.mjs")]);
  const res = await fetchCliConfig({ siteUrl: cfg.siteUrl, token: cfg.cliToken, timeoutMs });
  if (!res.ok) return { ok: false, code: res.code, error: res.error || "tidak diketahui" };
  const names = res.models.map((m) => m.model).filter(Boolean);
  if (!names.length) return { ok: false, error: "daftar model aktif di web kosong" };
  const pick = pickModelAfterSync(res, cfg);
  await saveConfig({
    baseUrl: pick.baseUrl,
    cred: pick.cred,
    models: res.models,
    model: pick.model,
  });
  const fresh = await loadConfig();
  Object.assign(cfg, { baseUrl: fresh.baseUrl, cred: fresh.cred, model: fresh.model, models: fresh.models });
  return { ok: true, count: fresh.models.length, model: fresh.model };
}

function modelInfo(cfg) {
  const list = Array.isArray(cfg.models) ? cfg.models : [];
  const hit = list.find((m) => m.model === cfg.model) || {};
  const name = hit.name && hit.name !== hit.model ? hit.name : cfg.model;
  const plan = hit.free === false || hit.premium === true ? "pro" : "free";
  return { name: name || "(model belum dipilih)", plan };
}

// ---------------- mode TUI (TTY) ----------------

async function startTuiRepl({ cfg, resume, policy, version, splashDone }) {
  const info = modelInfo(cfg);
  let session = resume || {
    id: newSessionId(),
    workdir: cfg.workdir,
    model: cfg.model,
    createdAt: new Date().toISOString(),
    messages: [],
  };
  // true kalau sesi ini sudah punya berkas di disk; dipakai untuk mendeteksi sesi dihapus.
  let savedOnce = Boolean(resume);

  const tui = new Tui({
    cfg,
    version,
    history: [],
    status: {
      modelLabel: info.name,
      plan: info.plan,
      thinking: cfg.thinking || "medium",
      policy: cfg.policy,
      sessionId: session.id,
      workdir: cfg.workdir,
    },
  });
  tui.mount();

  const welcome = resume
    ? `Melanjutkan sesi ${session.id} · ${cleanHistory(session.messages).length} pesan tersimpan`
    : `Sesi baru ${session.id} · ${cfg.workdir}`;
  tui.add({ kind: "info", text: `vkagent-ai v${version}${splashDone ? "" : " · siap"}` });
  tui.add({ kind: "info", text: welcome });
  tui.add({ kind: "meta", text: 'Ketik / untuk daftar perintah · Ctrl+T buka Thought · PgUp/PgDn gulir transcript' });
  if (resume) {
    const restored = entriesFromHistory(cleanHistory(session.messages));
    restored.forEach((e) => tui.add({ ...e, id: undefined }));
  }

  const approve =
    policy === "ask"
      ? async ({ name, args }) => tui.askApproval(`izinkan ${name} ${JSON.stringify(args).slice(0, 120)}`)
      : undefined;

  // Sesi bisa dihapus/dicabut dari web kapan saja, termasuk saat terminal cuma menganggur
  // di prompt. Karena itu sesi dipantau berkala dan terminal langsung dikunci saat ditolak.
  let kickedOut = false;
  let kickLine = "";
  let stopWatch = () => {};
  const kick = (reason, source) => {
    if (kickedOut) return;
    kickedOut = true;
    kickLine = source === "local" ? sessionDeletedLine(session.id) : sessionRevokedLine(reason);
    stopWatch();
    if (tui.busy && typeof tui.onCancel === "function") tui.onCancel();
    if (tui.approval) {
      const pending = tui.approval;
      tui.approval = null;
      pending.resolve(false);
    }
    tui.add({ kind: "error", text: kickLine });
    tui.draw();
    if (tui.pendingResolve) {
      const resolve = tui.pendingResolve;
      tui.pendingResolve = null;
      resolve("\u0003exit");
    }
  };
  stopWatch = startSessionWatch(cfg, {
    intervalMs: process.env.VKAGENT_AI_SESSION_WATCH_MS ?? 10000,
    onRevoked: (reason, source) => kick(reason, source),
    localCheck: async () => {
      if (!savedOnce) return null;
      return (await sessionExists(session.id)) ? null : "deleted";
    },
  });

  const refreshStatus = (patch = {}) => {
    const mi = modelInfo(cfg);
    tui.setStatus({
      modelLabel: mi.name,
      plan: mi.plan,
      policy: cfg.policy,
      sessionId: session.id,
      messages: cleanHistory(session.messages).length,
      ...patch,
    });
  };

  const slash = async (text) => {
    if (text === "/help") {
      tui.add({ kind: "info", text: HELP });
      return true;
    }
    if (text === "/clear") {
      session = { ...session, id: newSessionId(), messages: [], createdAt: new Date().toISOString() };
      savedOnce = false;
      tui.entries.length = 0;
      tui.expanded.clear();
      tui.add({ kind: "info", text: "Riwayat dibersihkan. Sesi baru: " + session.id });
      refreshStatus();
      return true;
    }
    if (text === "/session") {
      tui.add({
        kind: "info",
        text:
          `sesi ${session.id} · ${cleanHistory(session.messages).length} pesan · model ${cfg.model} · izin ${cfg.policy} · ${cfg.workdir}` +
          `\nlanjutkan nanti: vkagent-ai --session ${session.id} continue`,
      });
      return true;
    }
    if (text.startsWith("/cwd")) {
      const next = text.slice(4).trim();
      if (next) cfg.workdir = next.startsWith("/") ? next : `${cfg.workdir}/${next}`.replace(/\/+$/, "");
      tui.add({ kind: "info", text: "cwd: " + cfg.workdir });
      refreshStatus();
      return true;
    }
    if (text.startsWith("/model")) {
      const next = text.slice(6).trim();
      if (next === "refresh" || next === "sync") {
        tui.setBusy(true, "sync model");
        try {
          const [{ fetchCliConfig }, { saveConfig, loadConfig }] = await Promise.all([import("./auth.mjs"), import("./config.mjs")]);
          const res = await fetchCliConfig({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
          if (!res.ok) {
            tui.add({ kind: "error", text: (res.code === OUTDATED_CODE ? "" : "Gagal ambil daftar model: ") + (res.error || "tidak diketahui") });
            return true;
          }
          const pick = pickModelAfterSync(res, cfg);
          await saveConfig({ baseUrl: pick.baseUrl, cred: pick.cred, models: res.models, model: pick.model });
          const fresh = await loadConfig();
          Object.assign(cfg, { baseUrl: fresh.baseUrl, cred: fresh.cred, model: fresh.model, models: fresh.models });
          tui.add({ kind: "info", text: `Model dari web: ${fresh.models.length} tersedia, aktif ${fresh.model}` });
        } catch (err) {
          tui.add({ kind: "error", text: "Gagal ambil daftar model: " + err.message });
        } finally {
          tui.setBusy(false);
          refreshStatus();
        }
        return true;
      }
      if (!next) {
        const synced = await refreshActiveModels(cfg);
        const list = Array.isArray(cfg.models) ? cfg.models : [];
        const rows = list.map((m, i) => {
          const label = m.name && m.name !== m.model ? `${m.name} (${m.model})` : m.model;
          return `  ${m.model === cfg.model ? "*" : " "} ${i + 1}. ${label}`;
        });
        if (synced.code === OUTDATED_CODE) {
          // CLI ketinggalan versi: daftar model tidak ditampilkan sampai di-update.
          tui.add({ kind: "error", text: synced.error });
          refreshStatus();
          return true;
        }
        const note = synced.ok
          ? `${synced.count} model aktif (sinkron dari web)`
          : `daftar tersimpan — gagal sinkron dari web: ${synced.error}`;
        tui.add({ kind: "info", text: ["model aktif: " + cfg.model, ...rows, note].join("\n") });
        refreshStatus();
        return true;
      }
      const list = Array.isArray(cfg.models) ? cfg.models : [];
      const byIndex = /^\d+$/.test(next) ? list[Number(next) - 1] : null;
      const hit = byIndex || list.find((m) => m.model === next || m.name === next);
      if (hit) {
        cfg.model = hit.model;
        if (hit.baseUrl) cfg.baseUrl = hit.baseUrl;
        if (hit.cred) cfg.cred = hit.cred;
      } else cfg.model = next;
      try {
        const { saveConfig } = await import("./config.mjs");
        await saveConfig({ model: cfg.model, baseUrl: cfg.baseUrl, cred: cfg.cred });
        tui.add({ kind: "info", text: "model: " + cfg.model + " (tersimpan)" });
      } catch (err) {
        tui.add({ kind: "error", text: "model: " + cfg.model + " (gagal simpan ke config: " + err.message + ")" });
      }
      refreshStatus();
      return true;
    }
    if (text === "/") {
      tui.add({ kind: "info", text: SLASH_COMMANDS.map((c) => `  ${c.cmd.padEnd(12)} ${c.desc}`).join("\n") });
      return true;
    }
    if (text.startsWith("/")) {
      tui.add({ kind: "info", text: "Perintah tidak dikenal. Ketik /help atau / untuk daftar perintah." });
      return true;
    }
    return false;
  };

  const runTurn = async (text) => {
    const revoked = await revokedDuringSession(cfg);
    if (revoked) {
      kick(revoked, "server");
      return;
    }
    const controller = new AbortController();
    tui.onCancel = () => controller.abort();
    tui.setBusy(true, "berpikir");

    let assistantEntry = null;
    let thoughtEntry = null;
    const runs = [];
    let steps = 0;
    let total = 0;

    const finishThought = () => {
      if (thoughtEntry && !thoughtEntry.done) {
        thoughtEntry.done = true;
        tui.expanded.delete(thoughtEntry.id);
      }
      thoughtEntry = null;
    };

    try {
      const result = await runAgent({
        prompt: text,
        cfg,
        history: cleanHistory(session.messages),
        todos: session.todos || [],
        approve,
        signal: controller.signal,
        onEvent: (ev) => {
          if (ev.type === "thought") {
            if (!thoughtEntry) thoughtEntry = tui.add({ kind: "thought", text: "", done: false });
            thoughtEntry.text += ev.text;
            tui.draw();
          } else if (ev.type === "thought_done") {
            if (!thoughtEntry && ev.text) thoughtEntry = tui.add({ kind: "thought", text: ev.text, done: false });
            if (thoughtEntry && !thoughtEntry.text) thoughtEntry.text = ev.text;
            finishThought();
            tui.draw();
          } else if (ev.type === "delta") {
            finishThought();
            if (!assistantEntry) assistantEntry = tui.add({ kind: "assistant", text: "" });
            assistantEntry.text += ev.text;
            tui.draw();
          } else if (ev.type === "tool") {
            finishThought();
            const lbl = labelForTool(ev.name, ev.args);
            const entry = tui.add({
              kind: "run",
              verb: lbl.verb,
              detail: lbl.detail,
              ok: true,
              running: true,
              startedAt: Date.now(),
              step: ev.step,
              toolName: ev.name,
            });
            runs.push(entry);
            assistantEntry = null;
          } else if (ev.type === "tool_result") {
            const entry = runs.find((r) => r.running && r.toolName === ev.name && r.step === ev.step) || runs.find((r) => r.running);
            const output = String(ev.output ?? "");
            if (entry) {
              entry.running = false;
              entry.durationMs = Date.now() - (entry.startedAt || Date.now());
              entry.lines = output.split("\n").length;
              entry.result = output.slice(0, 4000);
              entry.ok = ev.allowed !== false && !/^error[:\s]/i.test(output);
            }
            tui.draw();
          } else if (ev.type === "final") {
            finishThought();
            steps = ev.step || steps;
            total = ev.usage?.total || total;
            if (!assistantEntry && ev.text) assistantEntry = tui.add({ kind: "assistant", text: ev.text });
            else if (assistantEntry && !assistantEntry.text && ev.text) assistantEntry.text = ev.text;
            tui.draw();
          } else if (ev.type === "abort") {
            finishThought();
            tui.add({ kind: "error", text: "proses dibatalkan" });
          }
        },
      });

      session = {
        ...session,
        workdir: cfg.workdir,
        model: cfg.model,
        title: session.title || text.slice(0, 80),
        messages: result.messages,
        todos: result.todos || session.todos || [],
        summary: result.summary || session.summary || "",
      };
      const wrote = await persistSession(session);
      if (wrote.saved) savedOnce = true;
      if (!wrote.saved && wrote.reason === "error") {
        tui.add({ kind: "error", text: saveFailedLine(session.id, wrote.error) });
      }
      if (!result.aborted) {
        tui.add({ kind: "meta", text: `${result.steps} langkah · ${result.usage.total} token · sesi ${session.id}` });
      }
    } catch (err) {
      finishThought();
      const prev = [...tui.entries].reverse().find((e) => e.kind === "error" && e.text === err.message);
      if (prev) prev.count = (prev.count || 1) + 1;
      else tui.add({ kind: "error", text: err.message });
    } finally {
      tui.onCancel = null;
      tui.setBusy(false);
      refreshStatus();
    }
  };

  let exitCode = 0;
  try {
    for (;;) {
      const line = await tui.prompt();
      if (kickedOut) {
        exitCode = 1;
        break;
      }
      if (line === "\u0003exit") break;
      const text = String(line).trim();
      if (!text) continue;
      if (text === "/exit" || text === "/quit") break;
      if (text.startsWith("/")) {
        await slash(text);
        continue;
      }
      tui.add({ kind: "user", text });
      await runTurn(text);
      if (kickedOut) {
        exitCode = 1;
        break;
      }
    }
  } finally {
    stopWatch();
    tui.unmount();
    const wrote = await persistSession(session);
    if (kickedOut) {
      // Layar TUI sudah ditutup: pesan error dicetak ulang supaya tetap terbaca.
      console.error(kickLine);
    } else if (wrote.saved) {
      if (process.stdout.isTTY) console.log(resumeHintLine(session.id));
    } else if (wrote.reason === "empty") {
      if (process.stdout.isTTY) console.log(emptySessionLine(session.id));
    } else {
      console.error(saveFailedLine(session.id, wrote.error));
    }
  }
  return exitCode;
}

// ---------------- mode plain (non-TTY) ----------------

function lineApprover(rl) {
  return ({ name, args }) =>
    new Promise((resolve) => {
      const preview = JSON.stringify(args).slice(0, 200);
      rl.question(`? izinkan ${name} ${preview} [y/N] `, (ans) => resolve(/^y(es)?$/i.test(ans.trim())));
    });
}

async function startPlainRepl({ cfg, resume, policy }) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "vkagent-ai> " });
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
      console.log(`lanjutkan nanti: vkagent-ai --session ${session.id} continue`);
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
          const [{ fetchCliConfig }, { saveConfig, loadConfig }] = await Promise.all([import("./auth.mjs"), import("./config.mjs")]);
          const res = await fetchCliConfig({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
          if (!res.ok) {
            console.log((res.code === OUTDATED_CODE ? "" : "Gagal ambil daftar model: ") + (res.error || "tidak diketahui"));
            return;
          }
          const pick = pickModelAfterSync(res, cfg);
          await saveConfig({ baseUrl: pick.baseUrl, cred: pick.cred, models: res.models, model: pick.model });
          const fresh = await loadConfig();
          Object.assign(cfg, { baseUrl: fresh.baseUrl, cred: fresh.cred, model: fresh.model, models: fresh.models });
          console.log(`Model dari web: ${fresh.models.length} tersedia, aktif ${fresh.model}`);
        } catch (err) {
          console.log("Gagal ambil daftar model: " + err.message);
        }
        return;
      }
      if (!next) {
        const synced = await refreshActiveModels(cfg);
        if (synced.code === OUTDATED_CODE) {
          console.log(synced.error);
          return;
        }
        const list = Array.isArray(cfg.models) ? cfg.models : [];
        if (list.length > 1) {
          console.log("model aktif:");
          list.forEach((m, i) => {
            const label = m.name && m.name !== m.model ? `${m.name} (${m.model})` : m.model;
            console.log(`  ${m.model === cfg.model ? "*" : " "} ${i + 1}. ${label}`);
          });
        }
        console.log("model: " + cfg.model);
        console.log(
          synced.ok
            ? `${synced.count} model aktif (sinkron dari web)`
            : `daftar tersimpan — gagal sinkron dari web: ${synced.error}`
        );
        return;
      }
      const list = Array.isArray(cfg.models) ? cfg.models : [];
      const byIndex = /^\d+$/.test(next) ? list[Number(next) - 1] : null;
      const hit = byIndex || list.find((m) => m.model === next || m.name === next);
      if (hit) {
        cfg.model = hit.model;
        if (hit.baseUrl) cfg.baseUrl = hit.baseUrl;
        if (hit.cred) cfg.cred = hit.cred;
      } else cfg.model = next;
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
    if (text === "/") {
      console.log(SLASH_COMMANDS.map((c) => `  ${c.cmd.padEnd(12)} ${c.desc}`).join("\n"));
      return;
    }
    if (text.startsWith("/")) {
      console.log("Perintah tidak dikenal. Ketik / untuk daftar perintah.");
      return;
    }

    const revoked = await revokedDuringSession(cfg);
    if (revoked) {
      console.error(sessionRevokedLine(revoked));
      process.exitCode = 1;
      rl.close();
      return;
    }

    running = true;
    let streamed = false;
    try {
      const result = await runAgent({
        prompt: text,
        cfg,
        history: cleanHistory(session.messages),
        todos: session.todos || [],
        approve,
        onEvent: (ev) => {
          if (ev.type === "delta") {
            process.stdout.write(ev.text);
            streamed = true;
          } else if (ev.type === "thought" || ev.type === "thought_done") {
            /* mode plain tidak menampilkan blok Thought */
          } else if (ev.type === "tool") {
            if (streamed) process.stdout.write("\n");
            streamed = false;
            const lbl = labelForTool(ev.name, ev.args);
            console.log(plainLine("run", `${lbl.verb} ${lbl.detail}`));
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
        todos: result.todos || session.todos || [],
        summary: result.summary || session.summary || "",
      };
      await saveSession(session).catch(() => {});
      console.log(`  (${result.steps} langkah, ${result.usage.total} token)`);
    } catch (err) {
      if (streamed) process.stdout.write("\n");
      console.error(plainLine("error", err.message));
    } finally {
      running = false;
    }
  };

  // Mode plain juga dipantau: sesi yang dicabut di web tidak menunggu baris berikutnya.
  const stopWatch = startSessionWatch(cfg, {
    intervalMs: process.env.VKAGENT_AI_SESSION_WATCH_MS ?? 10000,
    onRevoked: (reason, source) => {
      console.error(source === "local" ? sessionDeletedLine(session.id) : sessionRevokedLine(reason));
      process.exitCode = 1;
      rl.close();
    },
  });

  // Baris ditampung lewat event: stdin dari pipa bisa langsung EOF sebelum async iterator
  // dipasang, dan `for await (const line of rl)` akan menggantung menunggu selamanya.
  const queued = [];
  let wake = null;
  let closed = false;
  rl.on("line", (l) => {
    if (wake) {
      const w = wake;
      wake = null;
      w({ line: l });
    } else queued.push(l);
  });
  rl.on("close", () => {
    stopWatch();
    closed = true;
    if (wake) {
      const w = wake;
      wake = null;
      w({ done: true });
    }
  });
  const nextLine = () =>
    queued.length
      ? Promise.resolve({ line: queued.shift() })
      : closed
        ? Promise.resolve({ done: true })
        : new Promise((resolve) => (wake = resolve));

  if (resume) {
    const latest = await latestSession(cfg.workdir).catch(() => null);
    if (!latest && !resume.messages) console.log("(sesi terakhir tidak ditemukan, mulai bersih)");
  }

  while (true) {
    if (!closed) rl.prompt();
    const ev = await nextLine();
    if (ev.done) break;
    if (running) continue;
    await handle(ev.line);
  }
  const wrote = await persistSession(session);
  // Mode baris-per-baris tidak menggambar blok TUI, jadi tidak ada yang perlu dihapus:
  // riwayat perintah sebelumnya di terminal ini tetap utuh. Cukup beri petunjuk lanjut.
  if (wrote.saved) {
    if (process.stdout.isTTY) console.log(resumeHintLine(session.id));
  } else if (wrote.reason === "empty") {
    if (process.stdout.isTTY) console.log(emptySessionLine(session.id));
  } else {
    console.error(saveFailedLine(session.id, wrote.error));
  }
}

/**
 * Mulai REPL. Di TTY dengan dukungan terminal: TUI layar penuh ala capture.
 * Di non-TTY: REPL baris-per-baris biasa (untuk pipa / agen lain).
 */
export async function startRepl({ cfg, resume = null, policy, version = "", splashDone = false, tui = true } = {}) {
  const plainTerm = process.env.TERM === "dumb";
  const useTui = tui && process.stdout.isTTY && process.stdin.isTTY && process.env.VKAGENT_AI_PLAIN !== "1" && !plainTerm;
  if (!useTui) return startPlainRepl({ cfg, resume, policy: policy || cfg.policy });
  try {
    return await startTuiRepl({ cfg, resume, policy: policy || cfg.policy, version, splashDone });
  } catch (err) {
    // TUI gagal (terminal tidak mendukung layar penuh dsb.): pulihkan terminal lalu
    // lanjut di mode baris-per-baris supaya CLI tetap bisa dipakai, bukan layar hitam.
    rawRestore(process.stdout);
    console.error(`Tampilan layar penuh gagal (${err.message}) — lanjut mode baris-per-barisi.`);
    console.error("Untuk mematikan layar penuh permanen: jalankan dengan VKAGENT_AI_PLAIN=1 atau flag --plain.");
    return startPlainRepl({ cfg, resume, policy: policy || cfg.policy });
  }
}
