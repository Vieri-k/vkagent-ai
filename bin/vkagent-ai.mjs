#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CONFIG_FILE, FIELDS, HOME_DIR, SECRET_FIELDS, SESSION_DIR, loadConfig, loggedIn, publicConfig, ready, saveConfig } from "../src/config.mjs";
import { checkSession, deviceLogin, fetchCliConfig, fetchMe, revokeToken } from "../src/auth.mjs";
import { runAgent } from "../src/agent.mjs";
import { chatCompletion } from "../src/llm.mjs";
import { TOOLS } from "../src/tools.mjs";
import { cleanHistory, findSession, listSessions, loadSession, latestSession, newSessionId, removeSession, saveSession } from "../src/session.mjs";
import { startRepl } from "../src/repl.mjs";
import { runSplash, splashEnabled } from "../src/splash.mjs";
import { loginScreenEnabled, startLoginView } from "../src/loginscreen.mjs";
import { checkUpdate, clearUpdateCache, downloadTgz, installTgz } from "../src/update.mjs";
import { CLI_VERSION, OUTDATED_CODE, outdatedMessage } from "../src/version.mjs";

const VERSION = CLI_VERSION;

const HELP = `VK Agent CLI v${VERSION} — coding agent terminal (OpenAI-compatible)

Pemakaian:
  vkagent-ai                         splash -> (bila belum login) layar login di terminal -> TUI
  vkagent-ai login [--site <url>] [--device <nama>]   login akun (device flow); alias/back-compat, sama seperti di atas
                                                      --site opsional: default https://vkagent-ai.vieni.my.id
  vkagent-ai whoami                  tampilkan akun yang sedang login
  vkagent-ai logout                  cabut token akun di perangkat ini
  vkagent-ai run "<tugas>"           sekali jalan, cetak jawaban akhir
  vkagent-ai exec "<tugas>"          mode headless untuk agen CLI lain (--json = NDJSON event)
  vkagent-ai continue                lanjutkan sesi terakhir di direktori kerja ini
  vkagent-ai --session <id> continue lanjutkan sesi tertentu (id dari: vkagent-ai sessions list)
  vkagent-ai --session <id>          buka terminal langsung di sesi itu
  vkagent-ai --session <id> run "…"  sekali jalan dengan riwayat sesi itu
  vkagent-ai init [--base-url <url>] [--key <kredensial>] [--model <nama>] [--workdir <dir>]
  vkagent-ai config [show | set <field> <nilai> | sync]
                                      sync = ambil ulang baseUrl + daftar model dari web VK Agent
  vkagent-ai sessions [list | show <id> | resume <id> | rm <id>]
  vkagent-ai doctor [--ping]
  vkagent-ai update [--auto] [--check] [--force]
                                      cek versi terbaru + pasang sendiri (--auto = tanpa tanya)
  vkagent-ai schema                  JSON tool manifest + format event (untuk integrasi)
  vkagent-ai uninstall [--yes] [--keep-data] [--purge]
                                      copot agent di perangkat ini: cabut token, hapus config + sesi
  vkagent-ai version | help

Flag umum: --session <id> --continue --workdir <dir> --model <nama> --max-steps <n>
            --ask --yes --json --quiet --verbose
            --no-splash (langsung buka terminal tanpa loading screen)
            --no-login-screen (tampilkan URL + kode login sebagai baris teks biasa)
            --plain (tanpa TUI — mode baris-per-baris, sama dengan VKAGENT_AI_PLAIN=1)
            --alt-screen (TUI di layar alternatif; bawaan: digambar di layar utama)
            --keep-screen (biarkan isi transcript tetap di layar setelah /exit)
Field config: ${FIELDS.join(", ")}
Config file : ${CONFIG_FILE} (mode 600)
Env         : VKAGENT_AI_BASE_URL, VKAGENT_AI_CRED, VKAGENT_AI_MODEL, VKAGENT_AI_WORKDIR,
              VKAGENT_AI_SITE, VKAGENT_AI_TOKEN, VKAGENT_AI_HOME, VKAGENT_AI_CONFIG
`;

function parseArgs(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[name] = next;
        i += 1;
      } else {
        flags[name] = true;
      }
    } else {
      rest.push(arg);
    }
  }
  return { flags, rest };
}

async function applyCliFlags(cfg, flags) {
  if (flags.workdir) cfg.workdir = path.resolve(String(flags.workdir));
  if (flags.model) cfg.model = String(flags.model);
  if (flags["max-steps"]) cfg.maxSteps = Number(flags["max-steps"]) || cfg.maxSteps;
  if (flags.ask) cfg.policy = "ask";
  if (flags.yes) cfg.policy = "auto";
  if (flags["allow-bash"] === "false" || flags["no-bash"]) cfg.allowBash = false;
  return cfg;
}

function requireLogin(cfg) {
  if (loggedIn(cfg)) return true;
  console.error("vkagent-ai belum login. Jalankan: vkagent-ai login");
  process.exitCode = 1;
  return false;
}

function sessionRevokedLine(reason) {
  return (
    `Sesi di perangkat ini sudah dicabut di web${reason ? ` (${reason})` : ""}. ` +
    "Token lokal dihapus, silakan login ulang: vkagent-ai login"
  );
}

/** Hapus token lokal setelah server menolaknya, supaya CLI tidak bisa masuk lagi tanpa login. */
async function forgetLocalSession(cfg) {
  const patch = { cliToken: "", cliTokenExpiresAt: "", account: "" };
  if (cfg.cred === cfg.cliToken) patch.cred = "";
  await saveConfig(patch).catch(() => {});
  cfg.cliToken = "";
  cfg.cliTokenExpiresAt = "";
  cfg.account = "";
  if (patch.cred === "") cfg.cred = "";
}

/**
 * Verifikasi token lokal ke server sebelum CLI dipakai. Token yang sudah dicabut di web
 * (halaman Perangkat/CLI yang login) langsung dibersihkan dan CLI wajib login ulang.
 */
async function verifyAccountSession(cfg, { warnOffline = true } = {}) {
  const check = await checkSession({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
  if (check.ok) {
    if (check.offline && warnOffline) {
      console.error(`Peringatan: sesi belum bisa diverifikasi ke ${cfg.siteUrl} (${check.error}). Lanjut dengan token lokal.`);
    }
    return { ok: true, offline: Boolean(check.offline) };
  }
  await forgetLocalSession(cfg);
  console.error(sessionRevokedLine(check.reason));
  process.exitCode = 1;
  return { ok: false, reason: check.reason };
}

/**
 * Tarik baseUrl + daftar model dari panel model web VK Agent (Configuration > Model)
 * memakai token login. Hasilnya disimpan ke config.json dan mengubah cfg di tempat.
 */
async function syncModelConfig(cfg) {
  if (!loggedIn(cfg)) return { ok: false, error: "belum login" };
  const res = await fetchCliConfig({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
  if (!res.ok) return res;
  const names = res.models.map((m) => m.model);
  const patch = {
    baseUrl: res.baseUrl || cfg.baseUrl,
    cred: res.cred || cfg.cred,
    models: res.models,
  };
  if (res.model && names.includes(res.model)) patch.model = res.model;
  else if (cfg.model && names.includes(cfg.model)) patch.model = cfg.model;
  else if (names.length) patch.model = names[0];
  if (res.temperature != null && Number.isFinite(Number(res.temperature))) patch.temperature = Number(res.temperature);
  if (res.maxSteps != null && Number.isFinite(Number(res.maxSteps))) patch.maxSteps = Number(res.maxSteps);
  if (res.timeoutMs != null && Number.isFinite(Number(res.timeoutMs))) patch.timeoutMs = Number(res.timeoutMs);
  const saved = await saveConfig(patch);
  const fresh = await loadConfig();
  Object.assign(cfg, {
    baseUrl: fresh.baseUrl,
    cred: fresh.cred,
    model: fresh.model,
    models: fresh.models,
    temperature: fresh.temperature,
    maxSteps: fresh.maxSteps,
    timeoutMs: fresh.timeoutMs,
  });
  return { ok: true, count: fresh.models.length, model: fresh.model };
}

/** Loading screen sebelum terminal interaktif dibuka (hanya di TTY). */
async function runBootSplash(cfg, flags, { resume = false } = {}) {
  if (!splashEnabled({ flags })) return false;
  const os = await import("node:os");
  const home = os.homedir();
  const short = (p) => String(p || "").replace(home, "~").replace(/^(.{34}).*/, "$1…");
  const steps = [
    { label: "memuat konfigurasi", detail: short(cfg.siteUrl || "lokal") },
    { label: "akun", detail: cfg.account ? `@${cfg.account}` : "belum login" },
    { label: "model aktif", detail: short(cfg.model || "-") },
    { label: "direktori kerja", detail: short(cfg.workdir) },
    { label: "menyiapkan terminal", detail: resume ? "lanjut sesi terakhir" : "sesi baru" },
  ];
  await runSplash({ steps, version: `v${VERSION}`, subtitle: "terminal siap — selamat bekerja" });
  return true;
}

async function requireReady(cfg) {
  if (!requireLogin(cfg)) return false;
  if (!(await verifyAccountSession(cfg)).ok) return false;
  if (ready(cfg)) return true;
  // belum lengkap: coba tarik pengaturan model dari web sebelum menyerah
  const sync = await syncModelConfig(cfg);
  if (sync.ok && ready(cfg)) return true;
  console.error(
    "vkagent-ai belum lengkap." +
      (sync.ok === false && sync.error ? ` Sinkron pengaturan model gagal: ${sync.error}.` : "") +
      " Atur model di web VK Agent (Configuration > Model) lalu jalankan: vkagent-ai config sync"
  );
  process.exitCode = 1;
  return false;
}

function loginFailMessage(status, error) {
  return (
    {
      expired: "Kode login kedaluwarsa. Jalankan ulang: vkagent-ai login",
      denied: "Login ditolak di browser.",
      consumed: "Kode ini sudah dipakai. Jalankan ulang: vkagent-ai login",
      cancelled: "Login dibatalkan.",
      invalid: "Kode login tidak dikenal server.",
    }[status] || error || `Login gagal (${status}).`
  );
}

/**
 * Alur login satu pintu: device flow -> token tersimpan -> sync model dari web.
 * Di TTY menampilkan layar login dalam kotak (URL + kode perangkat + status
 * "menunggu login di browser..." + poll otomatis); di non-TTY tetap baris teks.
 * @returns {Promise<{ok:boolean, cfg?:any, syncError?:string}>}
 */
async function performLogin(flags) {
  const cfg0 = await loadConfig();
  const siteUrl = String(flags.site || flags["site-url"] || cfg0.siteUrl || "").replace(/\/+$/, "");
  if (!siteUrl) {
    console.error("siteUrl kosong. Jalankan: vkagent-ai (default https://vkagent-ai.vieni.my.id) atau --site <url-situs-akun>.");
    process.exitCode = 1;
    return { ok: false };
  }
  const deviceName = String(flags.device || `vkagent-ai@${(await import("node:os")).hostname()}`).slice(0, 80);
  const useScreen = loginScreenEnabled({ flags });

  const ac = new AbortController();
  let view = null;
  const onSigint = () => {
    ac.abort();
    if (view) view.cancel();
    process.removeListener("SIGINT", onSigint);
    console.error("Login dibatalkan.");
    process.exit(130);
  };
  process.once("SIGINT", onSigint);

  let result;
  try {
    result = await deviceLogin({
      siteUrl,
      deviceName,
      signal: ac.signal,
      onPrompt: (prompt) => {
        const { verificationUrl, userCode, expiresIn } = prompt;
        if (useScreen) {
          view = startLoginView({ verificationUrl, userCode, expiresIn, siteUrl });
        } else {
          console.log("Buka di browser: " + verificationUrl);
          console.log("Kode perangkat   : " + userCode);
          console.log(`Kode berlaku ${Math.round((Number(expiresIn) || 600) / 60)} menit.`);
          console.log("Menunggu persetujuan... (Ctrl+C untuk batal)");
        }
      },
    });
  } catch (err) {
    process.removeListener("SIGINT", onSigint);
    if (view) await view.finish("error");
    console.error("Login gagal: " + (err && err.message ? err.message : err));
    process.exitCode = 1;
    return { ok: false };
  }
  process.removeListener("SIGINT", onSigint);

  if (result.status !== "approved") {
    if (view) await view.finish(result.status);
    console.error(loginFailMessage(result.status, result.error));
    process.exitCode = result.status === "cancelled" ? 130 : 1;
    return { ok: false };
  }
  if (view) await view.finish("approved");

  const patch = {
    cliToken: result.token,
    cliTokenExpiresAt: result.expiresAt || "",
    account: result.account?.username || "",
    siteUrl,
    // semua request ke gateway memakai token akun
    cred: result.token,
  };
  if (flags["base-url"]) patch.baseUrl = String(flags["base-url"]);
  if (flags.model) patch.model = String(flags.model);
  if (flags.workdir) patch.workdir = path.resolve(String(flags.workdir));
  await saveConfig(patch);

  const who = result.account
    ? `${result.account.displayName || result.account.username} (@${result.account.username})`
    : "(akun tidak diketahui)";
  console.log(`Login berhasil sebagai ${who}.`);
  if (result.expiresAt) console.log("Token berlaku sampai: " + new Date(result.expiresAt).toLocaleString("id-ID"));
  console.log("Token tersimpan di " + CONFIG_FILE + " (mode 600)");

  // Pengaturan model dipusatkan di web VK Agent: tarik otomatis setelah login.
  const cfg = await loadConfig();
  const sync = await syncModelConfig(cfg);
  if (sync.ok) {
    console.log(`Model dari web: ${sync.count} tersedia, aktif ${sync.model}. Ganti di dalam CLI dengan: /model`);
  } else {
    console.log("Sinkron pengaturan model dari web gagal: " + (sync.error || "tidak diketahui"));
  }
  return { ok: true, cfg, syncError: sync.ok ? "" : sync.error || "tidak diketahui" };
}

/**
 * Pastikan akun login + konfigurasi siap untuk masuk TUI.
 * Di TTY: splash (sekali) -> layar login in-terminal bila belum login -> sync model.
 * Di non-TTY: pesan biasa + exit code 1 (tidak bisa login tanpa terminal).
 */
async function ensureInteractiveLogin(cfg, flags, { splashOpts = {} } = {}) {
  let splashed = false;
  if (loggedIn(cfg) && ready(cfg)) {
    // Token bisa dicabut dari halaman web kapan saja: cek ke server dulu sebelum masuk TUI.
    const check = await checkSession({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
    if (check.ok) {
      if (check.offline) {
        console.error(`Peringatan: sesi belum bisa diverifikasi ke ${cfg.siteUrl} (${check.error}). Lanjut dengan token lokal.`);
      }
      return { ok: true, cfg, splashed };
    }
    await forgetLocalSession(cfg);
    console.error(sessionRevokedLine(check.reason));
    if (!process.stdin.isTTY) {
      process.exitCode = 1;
      return { ok: false, cfg, splashed };
    }
    // TTY: lanjut ke layar login di bawah supaya pengguna diminta login ulang.
  }

  if (!loggedIn(cfg)) {
    if (!process.stdin.isTTY) {
      requireLogin(cfg);
      return { ok: false, cfg, splashed };
    }
    splashed = await runBootSplash(cfg, flags, splashOpts);
    const res = await performLogin(flags);
    if (!res.ok) return { ok: false, cfg, splashed };
    const next = await applyCliFlags(res.cfg, flags);
    if (!ready(next)) {
      console.error(
        "Belum lengkap: atur model vkagent-ai di web VK Agent (Configuration > Model), lalu jalankan: vkagent-ai config sync"
      );
      process.exitCode = 1;
      return { ok: false, cfg: next, splashed };
    }
    return { ok: true, cfg: next, splashed };
  }

  // sudah login tapi konfigurasi model belum lengkap: coba tarik dari web
  const sync = await syncModelConfig(cfg);
  if (sync.ok && ready(cfg)) return { ok: true, cfg, splashed };
  console.error(
    "vkagent-ai belum lengkap." +
      (sync.ok === false && sync.error ? ` Sinkron pengaturan model gagal: ${sync.error}.` : "") +
      " Atur model di web VK Agent (Configuration > Model) lalu jalankan: vkagent-ai config sync"
  );
  process.exitCode = 1;
  return { ok: false, cfg, splashed };
}

async function cmdLogin(flags) {
  const res = await performLogin(flags);
  if (!res.ok) return;
  const cfg = res.cfg;
  if (!ready(cfg)) {
    console.log("Belum lengkap: atur model vkagent-ai di web VK Agent (Configuration > Model), lalu jalankan: vkagent-ai config sync");
  } else if (process.stdin.isTTY && !flags["no-repl"]) {
    const c = applyCliFlags(cfg, flags);
    const splashed = await runBootSplash(c, flags);
    await startRepl({ cfg: c, policy: c.policy, version: VERSION, splashDone: splashed });
  }
}

async function cmdWhoami() {
  const cfg = await loadConfig();
  if (!requireLogin(cfg)) return;
  const me = await fetchMe({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
  if (!me.ok) {
    await forgetLocalSession(cfg);
    console.error(`Token tidak valid: ${me.reason}. Jalankan: vkagent-ai login`);
    process.exitCode = 1;
    return;
  }
  console.log(`Login sebagai : ${me.user.displayName || me.user.username} (@${me.user.username})`);
  console.log("Email         : " + me.user.email);
  console.log("Role          : " + me.user.role);
  console.log("Perangkat     : " + (me.auth.label || "-"));
  if (me.auth.expiresAt) console.log("Token berlaku : " + new Date(me.auth.expiresAt).toLocaleString("id-ID"));
  console.log("Server        : " + cfg.siteUrl);
}

async function cmdLogout() {
  const cfg = await loadConfig();
  if (!loggedIn(cfg)) {
    console.log("Belum login.");
    return;
  }
  const res = await revokeToken({ siteUrl: cfg.siteUrl, token: cfg.cliToken }).catch(() => ({ ok: false }));
  const patch = { cliToken: "", cliTokenExpiresAt: "", account: "" };
  if (cfg.cred === cfg.cliToken) patch.cred = "";
  await saveConfig(patch);
  console.log(res.ok ? "Token dicabut di server. Keluar dari akun." : "Token lokal dihapus (server tidak bisa dihubungi).");
  // Sesi percakapan TIDAK dihapus saat logout: tetap ada di ~/.vkagent-ai/sessions
  // supaya bisa dilanjutkan setelah login lagi.
  const kept = await listSessions().catch(() => []);
  if (kept.length) {
    console.log(`Sesi tersimpan: ${kept.length} (tidak dihapus).`);
    console.log(`Setelah login lagi, lanjutkan dengan: vkagent-ai --session ${kept[0].id} continue`);
  }
}

function confirmLine(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return rl.question(question).then((a) => /^y(es)?$/i.test(String(a).trim())).finally(() => rl.close());
}

/**
 * Copot agent di perangkat ini:
 *   1) cabut token akun di server (best effort — kalau offline, ingatkan cabut via halaman Akun)
 *   2) hapus config + riwayat sesi lokal (~/.vkagent-ai)
 *   3) opsional (--purge) copot paket global `npm uninstall -g vkagent-ai`
 */
async function cmdUninstall(flags) {
  const cfg = await loadConfig();
  const keepData = Boolean(flags["keep-data"]);
  const purge = Boolean(flags.purge);
  const yes = Boolean(flags.yes || flags.y);

  if (!yes) {
    if (!process.stdin.isTTY) {
      console.error("vkagent-ai uninstall menghapus config & sesi lokal. Di non-TTY pakai --yes: vkagent-ai uninstall --yes");
      process.exitCode = 2;
      return;
    }
    const ok = await confirmLine(`Copot vkagent-ai di perangkat ini? Config & sesi di ${HOME_DIR} akan dihapus. [y/N] `);
    if (!ok) {
      console.log("Dibatalkan.");
      return;
    }
  }

  // 1) cabut token akun (perangkat ini tidak bisa dipakai lagi walau file lokal belum terhapus)
  if (loggedIn(cfg)) {
    const r = await revokeToken({ siteUrl: cfg.siteUrl, token: cfg.cliToken }).catch((err) => ({ ok: false, reason: err.message }));
    if (r.ok) {
      console.log("OK  token perangkat dicabut di server (" + cfg.siteUrl + ")");
    } else {
      console.warn("!   token gagal dicabut otomatis (" + (r.reason || "server tidak bisa dihubungi") + ")");
      console.warn("    Cabut manual di halaman Akun: " + cfg.siteUrl + "/account (menu Perangkat / CLI yang login)");
    }
  } else {
    console.log("OK  tidak ada token login di perangkat ini");
  }

  // 2) hapus data lokal
  if (keepData) {
    console.log("OK  --keep-data: config & sesi dipertahankan di " + HOME_DIR);
  } else {
    for (const target of [CONFIG_FILE, SESSION_DIR]) {
      await fs.rm(target, { recursive: true, force: true });
      console.log("OK  dihapus: " + target);
    }
    // rmdir gagal kalau folder masih berisi berkas lain — itu sengaja: jangan hapus milik user
    await fs.rmdir(HOME_DIR).then(
      () => console.log("OK  folder kosong dihapus: " + HOME_DIR),
      () => {}
    );
  }

  // 3) paket global
  const npmCmd = "npm uninstall -g vkagent-ai";
  if (purge) {
    console.log("Mencopot paket global: " + npmCmd);
    const res = await removeGlobalPackage();
    if (!res.ok) {
      reportGlobalRemoveFailure(res.reason, res.detail);
      process.exitCode = 1;
      return;
    }
    console.log(res.viaSudo ? "OK  paket global vkagent-ai dicopot (lewat sudo)" : "OK  paket global vkagent-ai dicopot");
  } else {
    console.log("Langkah terakhir (paket global):\n  " + npmCmd);
    console.log("Kalau muncul EACCES (npm global milik root), pakai: sudo " + npmCmd);
    console.log("Atau jalankan sekalian: vkagent-ai uninstall --yes --purge");
  }
  console.log("Selesai. Cek sisa: ls -la " + HOME_DIR + " ; which vkagent-ai");
}

const execFileP = promisify(execFile);

/** Direktori paket global npm + folder bin-nya (best effort, untuk pesan perbaikan). */
async function npmGlobalPaths() {
  const out = {};
  for (const key of ["root", "prefix"]) {
    try {
      const r = await execFileP("npm", [key, "-g"], { timeout: 15000 });
      out[key] = String(r.stdout || "").trim();
    } catch {
      // npm tidak menjawab — biarkan kosong, pesan tetap jalan tanpa path
    }
  }
  out.bin = out.prefix ? path.join(out.prefix, "bin") : "";
  return out;
}

function isPermissionError(err) {
  const text = [err?.code, err?.stderr, err?.stdout, err?.message].filter(Boolean).join(" ");
  return /EACCES|EPERM|permission denied/i.test(text);
}

/**
 * Copot paket global `vkagent-ai`.
 * Kalau npm global milik root (EACCES saat rename), coba `sudo` saat sesi TTY;
 * di non-TTY kembalikan alasannya supaya pemanggil bisa mencetak perintah sudo yang tepat.
 */
async function removeGlobalPackage() {
  try {
    await execFileP("npm", ["uninstall", "-g", "vkagent-ai"], { timeout: 120000 });
    return { ok: true, viaSudo: false };
  } catch (err) {
    const perm = isPermissionError(err);
    if (perm && process.stdin.isTTY) {
      console.log("    npm global milik root — mencoba dengan sudo: sudo npm uninstall -g vkagent-ai");
      try {
        await execFileP("sudo", ["npm", "uninstall", "-g", "vkagent-ai"], { timeout: 180000 });
        return { ok: true, viaSudo: true };
      } catch (err2) {
        return { ok: false, reason: "EACCES", detail: String(err2.stderr || err2.message || "").trim() };
      }
    }
    if (perm) return { ok: false, reason: "EACCES", detail: String(err.stderr || err.message || "").trim() };
    return { ok: false, reason: "LAIN", detail: String(err.stderr || err.message || "").trim() };
  }
}

async function reportGlobalRemoveFailure(reason, detail) {
  const first = String(detail || "").split("\n").find((l) => l.trim()) || "npm gagal copot paket global";
  console.error("!   gagal copot paket global vkagent-ai: " + first.trim());
  if (reason !== "EACCES") {
    console.error("    Jalankan manual: npm uninstall -g vkagent-ai");
    return;
  }
  const gp = await npmGlobalPaths();
  const pkgDir = gp.root ? path.join(gp.root, "vkagent-ai") : "$(npm root -g)/vkagent-ai";
  const binLink = gp.bin ? path.join(gp.bin, "vkagent-ai") : "$(npm prefix -g)/bin/vkagent-ai";
  console.error("    Sebab: folder paket global milik root, npm tidak boleh rename tanpa hak admin.");
  console.error("    Data lokal & token sudah dicabut; yang tersisa hanya paket global. Jalankan salah satu:");
  console.error("      sudo npm uninstall -g vkagent-ai");
  console.error("    Kalau sudo pun masih gagal (sisa folder npm), hapus manual lalu cek:");
  console.error("      sudo rm -rf " + pkgDir + " " + binLink);
  console.error("      which vkagent-ai   # harus kosong");
}

async function cmdUpdate(flags) {
  const cfg = await loadConfig();
  const siteUrl = String(flags.site || cfg.siteUrl || "").replace(/\/+$/, "");
  const auto = Boolean(flags.auto);
  if (!siteUrl) {
    console.error("siteUrl kosong. Jalankan: vkagent-ai config set siteUrl https://vkagent-ai.vieni.my.id");
    process.exitCode = 1;
    return;
  }
  console.log(`vkagent-ai terpasang: v${VERSION}`);
  const res = await checkUpdate({ siteUrl, currentVersion: VERSION, force: true, timeoutMs: 8000 });
  if (!res.latest) {
    console.error("Gagal cek versi terbaru: " + (res.error || "server tidak menjawab"));
    process.exitCode = 1;
    return;
  }
  console.log(`versi terbaru di server: v${res.latest.version}`);
  if (!res.updateAvailable && !flags.force) {
    console.log("Sudah versi terbaru.");
    return;
  }
  if (flags.check) {
    console.log(`Update tersedia: v${res.latest.version}. Jalankan: vkagent-ai update`);
    return;
  }
  if (!auto) {
    if (!process.stdin.isTTY) {
      console.error("Di non-TTY pakai --auto: vkagent-ai update --auto");
      process.exitCode = 2;
      return;
    }
    const ok = await confirmLine(`Pasang v${res.latest.version} sekarang? [Y/n] `);
    if (!ok) {
      console.log("Dibatalkan.");
      return;
    }
  }
  console.log("Mengunduh " + res.latest.tgzUrl);
  const dl = await downloadTgz(res.latest.tgzUrl);
  if (res.latest.sha256 && dl.sha256 !== res.latest.sha256) {
    console.error("GAGAL: sha256 paket tidak cocok (unduhan rusak/diubah).");
    process.exitCode = 1;
    return;
  }
  const inst = await installTgz(dl.path);
  if (!inst.ok) {
    console.error("Gagal memasang v" + res.latest.version + ": " + inst.message);
    process.exitCode = 1;
    return;
  }
  await clearUpdateCache();
  console.log(`OK  v${res.latest.version} terpasang (${inst.method}). Cek: vkagent-ai version`);
}

async function cmdInit(flags) {
  const patch = {};
  if (flags["base-url"]) patch.baseUrl = String(flags["base-url"]);
  const cred = flags.key || process.env.VKAGENT_AI_CRED;
  if (cred) patch.cred = String(cred);
  if (flags.model) patch.model = String(flags.model);
  if (flags.temperature) patch.temperature = Number(flags.temperature);
  if (flags["max-steps"]) patch.maxSteps = Number(flags["max-steps"]);
  if (flags.workdir) patch.workdir = path.resolve(String(flags.workdir));
  if (flags.ask) patch.policy = "ask";
  if (flags["no-bash"]) patch.allowBash = false;

  const saved = await saveConfig(patch);
  console.log("Konfigurasi tersimpan di " + CONFIG_FILE + " (mode 600)");
  console.log(JSON.stringify(publicConfig(saved), null, 2));
  if (!ready(saved)) {
    console.log("\nBelum lengkap. Isi kredensial dengan:");
    console.log("  vkagent-ai config set cred <nilai>");
    console.log("  atau: VKAGENT_AI_CRED=... vkagent-ai init");
  } else {
    console.log("\nSiap dipakai: vkagent-ai");
  }
}

async function cmdConfig(args) {
  const cfg = await loadConfig();
  if (!args.length || args[0] === "show") {
    console.log(JSON.stringify(publicConfig(cfg), null, 2));
    return;
  }
  if (args[0] === "sync") {
    const result = await syncModelConfig(cfg);
    if (!result.ok) {
      console.error(
        result.code === OUTDATED_CODE ? result.error : "Gagal sinkron pengaturan model dari web: " + (result.error || "tidak diketahui")
      );
      process.exitCode = 1;
      return;
    }
    console.log(`OK  ${result.count} model dari web, aktif: ${result.model}`);
    for (const m of cfg.models) console.log(`  ${m.model === result.model ? "*" : " "} ${m.name || m.model}`);
    console.log("Ganti model: vkagent-ai config set model <nama>");
    return;
  }
  if (args[0] === "set") {
    const field = args[1];
    const value = args.slice(2).join(" ");
    if (!field || value === "") {
      console.error("Pemakaian: vkagent-ai config set <field> <nilai>");
      process.exitCode = 2;
      return;
    }
    if (!FIELDS.includes(field)) {
      console.error(`Field tidak dikenal: ${field}. Pilihan: ${FIELDS.join(", ")}`);
      process.exitCode = 2;
      return;
    }
    let parsed = value;
    if (field === "allowBash" || field === "autoUpdate") parsed = !(value === "false" || value === "0");
    if (field === "temperature" || field === "maxSteps" || field === "timeoutMs") parsed = Number(value);
    if (field === "policy") parsed = value === "ask" ? "ask" : "auto";
    const next = await saveConfig({ [field]: parsed });
    console.log(`Tersimpan: ${field} = ${SECRET_FIELDS.includes(field) ? publicConfig(next)[field] : String(next[field])}`);
    return;
  }
  console.error("Pemakaian: vkagent-ai config [show | set <field> <nilai> | sync]");
  process.exitCode = 2;
}

async function cmdDoctor(flags) {
  const cfg = await loadConfig();
  const major = Number(process.versions.node.split(".")[0]);
  const loginOk = loggedIn(cfg);
  const checks = [
    ["Node >= 20", major >= 20, process.versions.node],
    ["config ada", await fs.access(CONFIG_FILE).then(() => true).catch(() => false), CONFIG_FILE],
    ["login akun", loginOk, loginOk ? `@${cfg.account || "?"} · token ${publicConfig(cfg).cliToken}` : "belum login — jalankan: vkagent-ai login"],
    ["siteUrl", Boolean(cfg.siteUrl), cfg.siteUrl || "(kosong) — isi: vkagent-ai config set siteUrl <url-situs-akun>"],
    ["baseUrl", Boolean(cfg.baseUrl), cfg.baseUrl || "(kosong) — isi: vkagent-ai config set baseUrl <url-gateway>/v1"],
    ["kredensial", Boolean(cfg.cred), cfg.cred ? publicConfig(cfg).cred : "(kosong)"],
    ["model", Boolean(cfg.model), cfg.model || "(kosong)"],
    ["daftar model", true, `${(cfg.models || []).length} model — sinkron dari web: vkagent-ai config sync`],
    ["workdir", await fs.access(cfg.workdir).then(() => true).catch(() => false), cfg.workdir],
    [
      "terminal",
      true,
      `stdin ${process.stdin.isTTY ? "TTY" : "bukan TTY"} · stdout ${process.stdout.isTTY ? "TTY" : "bukan TTY"}` +
        ` · TERM=${process.env.TERM || "(kosong)"} · ${process.stdout.columns || 80}x${process.stdout.rows || 24}` +
        ` · tampilan ${
          process.env.VKAGENT_AI_PLAIN === "1" || process.env.TERM === "dumb"
            ? "baris-per-baris (VKAGENT_AI_PLAIN/TERM=dumb)"
            : process.stdin.isTTY && process.stdout.isTTY
              ? `TUI ${process.env.VKAGENT_AI_ALT_SCREEN === "1" ? "layar alternatif (--alt-screen)" : "di layar utama, tanpa alternate screen (bawaan)"}`
              : "baris-per-baris (non-TTY)"
        }`,
    ],
  ];
  for (const [label, ok, detail] of checks) console.log(`${ok ? "OK  " : "FAIL"}  ${label}: ${detail}`);

  let healthy = checks.every((c) => c[1]);
  if (loginOk && !flags.ping) {
    // cek cepat token masih diterima server login
    try {
      const me = await fetchMe({ siteUrl: cfg.siteUrl, token: cfg.cliToken });
      console.log(`${me.ok ? "OK  " : "FAIL"}  token akun: ${me.ok ? `diterima server sebagai @${me.user.username}` : me.reason}`);
      if (!me.ok) healthy = false;
    } catch (err) {
      console.log("SKIP  token akun: " + err.message);
    }
  }
  if (flags.ping && ready(cfg)) {
    try {
      const res = await chatCompletion({ messages: [{ role: "user", content: "balas satu kata: siap" }], cfg, maxTokens: 16 });
      console.log(`OK    ping: ${(res.latencyMs / 1000).toFixed(1)} dtk, model ${res.model}, balasan "${String(res.message.content).slice(0, 60)}"`);
    } catch (err) {
      healthy = false;
      console.log("FAIL  ping: " + err.message);
    }
  } else if (flags.ping) {
    console.log("SKIP  ping: konfigurasi belum lengkap");
  }
  if (!healthy) process.exitCode = 1;
}

function makePrinter(flags) {
  const json = flags.json === true;
  const quiet = flags.quiet === true;
  const verbose = flags.verbose === true || flags.v === true;
  let streamed = false;

  const emit = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");

  const onEvent = (ev) => {
    if (json) {
      if (ev.type === "delta") emit({ type: "delta", text: ev.text });
      else if (ev.type === "tool") emit({ type: "tool", step: ev.step, name: ev.name, args: ev.args });
      else if (ev.type === "tool_result") emit({ type: "tool_result", step: ev.step, name: ev.name, ok: ev.allowed !== false, output: ev.output });
      else if (ev.type === "final") emit({ type: "final", text: ev.text, steps: ev.step, usage: ev.usage });
      return;
    }
    if (ev.type === "delta") {
      if (!quiet) {
        process.stdout.write(ev.text);
        streamed = true;
      }
    } else if (ev.type === "tool") {
      if (streamed) process.stdout.write("\n");
      streamed = false;
      if (verbose || !quiet) console.error(`[${ev.step}] ${ev.name} ${JSON.stringify(ev.args).slice(0, 160)}`);
    } else if (ev.type === "tool_result") {
      if (verbose) console.error(`     → ${ev.output.replace(/\n/g, " ").slice(0, 160)}`);
    }
  };
  return { onEvent, json, quiet, verbose, hasStreamed: () => streamed, resetStreamed: () => { streamed = false; } };
}

// Baca prompt dari stdin pipe. Pipe yang terbuka tapi tidak pernah menulis
// (mis. dijalankan dari orkestrator tanpa input) bikin proses menggantung,
// jadi kalau tidak ada byte masuk dalam 200ms kita anggap stdin kosong.
function readStdin({ idleMs = 200, maxBytes = 256 * 1024 } = {}) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.pause();
      resolve(Buffer.concat(chunks).toString("utf8"));
    };
    const timer = setTimeout(done, idleMs);
    process.stdin.on("data", (chunk) => {
      chunks.push(chunk);
      size += chunk.length;
      clearTimeout(timer);
      if (size >= maxBytes) done();
    });
    process.stdin.once("end", done);
    process.stdin.once("error", done);
    process.stdin.resume();
  });
}

async function collectPrompt(rest) {
  let prompt = rest.join(" ").trim();
  if (!prompt && !process.stdin.isTTY) {
    prompt = (await readStdin()).trim();
  }
  return prompt;
}

async function cmdRun(rest, flags, { oneShot = false } = {}) {
  const prompt = await collectPrompt(rest);
  if (!prompt) {
    console.error('Pemakaian: vkagent-ai ' + (oneShot ? 'run "<tugas>"' : 'exec "<tugas>"'));
    process.exitCode = 2;
    return;
  }
  const cfg = await applyCliFlags(await loadConfig(), flags);
  if (!(await enforceLatestVersion(cfg, flags))) return;
  if (!(await requireReady(cfg))) return;

  let session = null;
  if (flags.session && flags.session !== true) {
    const picked = await findSession(String(flags.session));
    if (picked.error) {
      console.error(picked.error);
      process.exitCode = picked.code;
      return;
    }
    session = picked.session;
  } else if (flags.continue || flags.continue === true) {
    session = await latestSession(cfg.workdir);
  }
  const printer = makePrinter(flags);
  const ttyAsk = cfg.policy === "ask" && process.stdin.isTTY;
  const approve = ttyAsk
    ? async ({ name, args }) => {
        const rl = (await import("node:readline")).createInterface({ input: process.stdin, output: process.stdout });
        const answer = await new Promise((res) => rl.question(`? izinkan ${name} ${JSON.stringify(args).slice(0, 160)} [y/N] `, res));
        rl.close();
        return /^y(es)?$/i.test(answer.trim());
      }
    : cfg.policy === "ask"
      ? async () => false
      : undefined;

  const result = await runAgent({
    prompt,
    cfg,
    history: session ? cleanHistory(session.messages) : [],
    todos: session?.todos || [],
    approve,
    onEvent: printer.onEvent,
  });
  if (!flags["no-save"]) {
    const saveId = session?.id || newSessionId();
    try {
      await saveSession({
        id: saveId,
        workdir: cfg.workdir,
        model: cfg.model,
        title: session?.title || prompt.slice(0, 80),
        createdAt: session?.createdAt || new Date().toISOString(),
        messages: result.messages,
        todos: result.todos || [],
        summary: result.summary || session?.summary || "",
      });
    } catch (err) {
      console.error(`GAGAL menyimpan sesi ${saveId}: ${err && err.message ? err.message : err}. Sesi ini tidak bisa dilanjutkan.`);
    }
  }
  if (printer.json) {
    if (result.aborted) process.exitCode = 130;
    return;
  }
  if (!printer.quiet && !printer.hasStreamed() && !result.aborted) console.log(result.text);
  else if (printer.hasStreamed()) process.stdout.write("\n");
  if (printer.verbose) console.error(`(${result.steps} langkah, ${result.usage.total} token)`);
  if (result.aborted) process.exitCode = 130;
}

/**
 * Wajib-update: begitu situs akun punya rilis lebih baru, CLI yang belum di-update
 * berhenti di sini dengan pesan update — jadi tidak bisa memakai model yang terdaftar.
 * Server juga menolak daftar model (HTTP 426) untuk versi lama, ini lapis pertama.
 */
async function enforceLatestVersion(cfg, flags) {
  if (process.env.VKAGENT_AI_NO_UPDATE_GATE === "1") return true;
  const siteUrl = String(flags.site || cfg.siteUrl || "").replace(/\/+$/, "");
  if (!siteUrl) return true;
  const r = await checkUpdate({ siteUrl, currentVersion: VERSION, timeoutMs: 4000 });
  if (!r.updateAvailable || !r.latest) return true;
  const msg = outdatedMessage({ current: VERSION, min: r.latest.version });
  if (cfg.autoUpdate) {
    console.error(`vkagent-ai: versi baru v${r.latest.version} terdeteksi, memasang otomatis...`);
    try {
      const dl = await downloadTgz(r.latest.tgzUrl);
      if (r.latest.sha256 && dl.sha256 !== r.latest.sha256) throw new Error("sha256 paket tidak cocok");
      const inst = await installTgz(dl.path, { allowSudo: false });
      if (!inst.ok) throw new Error(inst.message);
      await clearUpdateCache();
      console.error(`OK  v${r.latest.version} terpasang. Jalankan ulang perintah ini.`);
    } catch (err) {
      console.error(`${msg} (update otomatis gagal: ${err.message})`);
    }
  } else {
    console.error(msg);
  }
  process.exitCode = 1;
  return false;
}

/** Ambil sesi dari --session <id> (kalau ada). Gagal -> cetak sebab + set exit code. */
async function sessionFromFlags(flags) {
  if (!flags.session) return { resume: null, error: false };
  if (flags.session === true) {
    console.error("Id sesi kosong. Contoh: vkagent-ai --session 20261227-221711-k6qj continue");
    process.exitCode = 2;
    return { resume: null, error: true };
  }
  const picked = await findSession(String(flags.session));
  if (picked.error) {
    console.error(picked.error);
    process.exitCode = picked.code;
    return { resume: null, error: true };
  }
  return { resume: picked.session, error: false };
}

async function cmdContinue(flags) {
  let cfg = await applyCliFlags(await loadConfig(), flags);
  if (!(await enforceLatestVersion(cfg, flags))) return;
  const picked = await sessionFromFlags(flags);
  if (picked.error) return;
  const resume = picked.resume || (await latestSession(cfg.workdir));
  if (!resume) {
    console.error("Belum ada sesi di " + cfg.workdir + ". Jalankan: vkagent-ai");
    process.exitCode = 1;
    return;
  }
  const ensure = await ensureInteractiveLogin(cfg, flags, { splashOpts: { resume: true } });
  if (!ensure.ok) return;
  cfg = ensure.cfg;
  const splashed = ensure.splashed ? true : await runBootSplash(cfg, flags, { resume: true });
  await startRepl({ cfg, resume, policy: cfg.policy, version: VERSION, splashDone: splashed });
}

async function cmdSessions(args) {
  const sub = args[0] || "list";
  if (sub === "list") {
    const items = await listSessions();
    if (!items.length) return console.log("(belum ada sesi)");
    for (const s of items) console.log(`${s.id}  ${s.updatedAt}  ${s.model}  ${s.workdir}  (${s.messages} pesan)`);
    console.log("\nLanjutkan sesi: vkagent-ai --session <id> continue");
    return;
  }
  if (sub === "show") {
    if (!args[1]) return console.error("Pemakaian: vkagent-ai sessions show <id>");
    const s = await loadSession(args[1]);
    console.log(JSON.stringify({ id: s.id, workdir: s.workdir, model: s.model, updatedAt: s.updatedAt }, null, 2));
    for (const m of cleanHistory(s.messages)) {
      const body = typeof m.content === "string" ? m.content.replace(/\s+/g, " ").slice(0, 160) : "";
      console.log(`${m.role}: ${body || "(tool call)"}`);
    }
    return;
  }
  if (sub === "resume") {
    if (!args[1]) return console.error("Pemakaian: vkagent-ai sessions resume <id>");
    return cmdContinue({ session: args[1] });
  }
  if (sub === "rm") {
    if (!args[1]) return console.error("Pemakaian: vkagent-ai sessions rm <id>");
    await removeSession(args[1]);
    console.log("dihapus: " + args[1]);
    return;
  }
  console.error("Pemakaian: vkagent-ai sessions [list | show <id> | resume <id> | rm <id>]");
  process.exitCode = 2;
}

function cmdSchema() {
  console.log(
    JSON.stringify(
      {
        name: "vkagent-ai",
        version: VERSION,
        tools: TOOLS,
        stream: {
          flag: "--json",
          format: "ndjson",
          events: ["delta", "tool", "tool_result", "final"],
        },
        exitCodes: { 0: "sukses", 1: "error/konfigurasi", 2: "pemakaian salah", 130: "dibatalkan" },
      },
      null,
      2
    )
  );
}

const { flags, rest } = parseArgs(process.argv.slice(2));
if (flags.plain === true) process.env.VKAGENT_AI_PLAIN = "1";
if (flags["alt-screen"] === true) process.env.VKAGENT_AI_ALT_SCREEN = "1";
if (flags["keep-screen"] === true) process.env.VKAGENT_AI_KEEP_SCREEN = "1";
const cmd = flags.version ? "version" : rest.shift() || (process.stdin.isTTY ? "repl" : "exec");

// Cek versi terbaru di latar belakang (cache harian, maks 1 request/hari) — tidak menahan perintah.
const SKIP_UPDATE_CHECK = ["update", "version", "help", "schema", "uninstall"].includes(cmd)
  || flags.help === true || flags.version === true || flags.quiet === true || flags.json === true
  || process.env.VKAGENT_AI_NO_UPDATE_CHECK === "1";
let updateCheckPromise = null;
if (!SKIP_UPDATE_CHECK) {
  updateCheckPromise = (async () => {
    const cfg = await loadConfig();
    const r = await checkUpdate({ siteUrl: flags.site || cfg.siteUrl, currentVersion: VERSION });
    if (!r.updateAvailable || !r.latest) return "";
    if (cfg.autoUpdate) {
      // autoUpdate aktif: pasang sendiri di proses terpisah supaya perintah ini tidak melambat.
      const { spawn } = await import("node:child_process");
      const self = new URL(import.meta.url).pathname;
      const child = spawn(process.execPath, [self, "update", "--auto", "--quiet"], { detached: true, stdio: "ignore" });
      child.unref();
      return `vkagent-ai: memperbarui ke v${r.latest.version} di latar belakang...`;
    }
    return `vkagent-ai: versi baru v${r.latest.version} tersedia (terpasang v${VERSION}). Jalankan: vkagent-ai update`;
  })().catch(() => "");
}

try {
  if (cmd === "help" || flags.help === true) console.log(HELP);
  else if (cmd === "version") console.log(VERSION);
  else if (cmd === "login") await cmdLogin(flags);
  else if (cmd === "whoami") await cmdWhoami();
  else if (cmd === "logout") await cmdLogout();
  else if (cmd === "init") await cmdInit(flags);
  else if (cmd === "config") await cmdConfig(rest);
  else if (cmd === "doctor") await cmdDoctor(flags);
  else if (cmd === "run") await cmdRun(rest, flags, { oneShot: true });
  else if (cmd === "exec") await cmdRun(rest, flags, { oneShot: false });
  else if (cmd === "continue") await cmdContinue(flags);
  else if (cmd === "sessions") await cmdSessions(rest);
  else if (cmd === "update") await cmdUpdate(flags);
  else if (cmd === "schema") cmdSchema();
  else if (cmd === "uninstall") await cmdUninstall(flags);
  else if (cmd === "repl") {
    const picked = await sessionFromFlags(flags);
    if (!picked.error) {
      let cfg = await applyCliFlags(await loadConfig(), flags);
      const resume = Boolean(picked.resume);
      if (!(await enforceLatestVersion(cfg, flags))) {
        process.exitCode = 1;
      } else {
      // Instalasi baru: splash tampil dulu -> layar login di terminal (bila belum login)
      // -> token tersimpan + sync model dari web -> langsung masuk TUI.
      const ensure = await ensureInteractiveLogin(cfg, flags, { splashOpts: { resume } });
      if (ensure.ok) {
        cfg = ensure.cfg;
        const splashed = ensure.splashed ? true : await runBootSplash(cfg, flags, { resume });
        const replCode = resume
          ? await startRepl({ cfg, resume: picked.resume, policy: cfg.policy, version: VERSION, splashDone: splashed })
          : await startRepl({ cfg, policy: cfg.policy, version: VERSION, splashDone: splashed });
        // Sesi dicabut di web: REPL keluar dengan 1 supaya skrip/agen tahu terminal dikunci.
        if (replCode) process.exitCode = replCode;
      }
      }
    }
  } else {
    console.error(`Perintah tidak dikenal: ${cmd}\n`);
    console.log(HELP);
    process.exitCode = 2;
  }
} catch (err) {
  console.error("vkagent-ai error: " + err.message);
  process.exitCode = 1;
}

if (updateCheckPromise) {
  const notice = await Promise.race([
    updateCheckPromise,
    new Promise((resolve) => setTimeout(() => resolve(""), 1500)),
  ]);
  if (notice) console.error(notice);
}
