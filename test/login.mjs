/**
 * Uji alur login akun vkagent-cli (device flow) dengan server tiruan lokal:
 *   login -> tampilkan URL + kode -> polling -> token tersimpan mode 600
 *   whoami, doctor, logout, dan blokir run/exec saat belum login.
 * Jalankan: node test/login.mjs
 */
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileP = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, "..", "bin", "vkagent-cli.mjs");
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "vkagent-cli-login-"));
const home = path.join(tmp, "home");
const cfgPath = path.join(home, "config.json");

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { resolve({}); }
    });
  });
}

// ---- server login tiruan ----
const devices = new Map();
let approvedMode = "approve";
let revokeCalls = 0;
let meCalls = 0;
// /api/auth/me menolak (401) mulai panggilan ke-N: meniru sesi dicabut dari web.
let meRevokedFrom = Infinity;
const site = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const json = (status, obj) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (req.method === "POST" && url.pathname === "/api/device/start") {
    const body = await readBody(req);
    const deviceCode = "dc_" + Math.random().toString(36).slice(2);
    const userCode = "VK-7QK2-9XPD";
    devices.set(deviceCode, { userCode, deviceName: body.deviceName || "vkagent-cli", polls: 0, status: "pending" });
    return json(200, {
      ok: true,
      deviceCode,
      userCode,
      verificationUrl: `https://situs-akun.contoh/device?code=${userCode}`,
      expiresIn: 600,
      interval: 1,
      deviceName: body.deviceName || "vkagent-cli",
    });
  }
  if (req.method === "POST" && url.pathname === "/api/device/poll") {
    const body = await readBody(req);
    const d = devices.get(body.deviceCode);
    if (!d) return json(404, { ok: false, status: "invalid", error: "device_code tidak dikenal" });
    d.polls += 1;
    if (approvedMode === "deny" && d.polls >= 2) return json(200, { ok: true, status: "denied" });
    if (approvedMode === "expired" && d.polls >= 2) return json(200, { ok: true, status: "expired" });
    if (d.polls < 2) return json(200, { ok: true, status: "pending", interval: 1 });
    if (d.status === "consumed") return json(200, { ok: true, status: "consumed" });
    d.status = "consumed";
    return json(200, {
      ok: true,
      status: "approved",
      token: "vk_live_" + "UjiToken".repeat(6),
      label: d.deviceName,
      expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
      account: { id: 7, username: "tirta", email: "tirta@contoh.id", displayName: "Tirta Purnomo", role: "member" },
    });
  }
  if (req.method === "GET" && url.pathname === "/api/auth/me") {
    meCalls += 1;
    const h = String(req.headers.authorization || "");
    if (!h.startsWith("Bearer vk_live_")) return json(401, { ok: false, error: "Belum login" });
    if (meCalls >= meRevokedFrom) return json(401, { ok: false, error: "Sesi sudah dicabut di web" });
    return json(200, {
      ok: true,
      user: { id: 7, username: "tirta", email: "tirta@contoh.id", displayName: "Tirta Purnomo", role: "member" },
      auth: { kind: "cli", label: "vkagent-cli@uji", expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString() },
    });
  }
  if (req.method === "POST" && url.pathname === "/api/auth/logout") {
    revokeCalls += 1;
    return json(200, { ok: true, revokedCliTokens: 1 });
  }
  return json(404, { ok: false, error: "tidak ada" });
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const SITE = `http://127.0.0.1:${site.address().port}`;

const env = { ...process.env, VKAGENT_CLI_HOME: home, VKAGENT_CLI_CONFIG: cfgPath, VKAGENT_CLI_SITE: SITE };
delete env.VKAGENT_CLI_TOKEN;
delete env.VKAGENT_CLI_CRED;

async function cli(args, extraEnv = {}) {
  try {
    const { stdout, stderr } = await execFileP(process.execPath, [bin, ...args], { env: { ...env, ...extraEnv }, cwd: tmp });
    return { code: 0, stdout, stderr };
  } catch (e) {
    return { code: e.code ?? 1, stdout: e.stdout || "", stderr: e.stderr || "" };
  }
}

function cliWithInput(args, input, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, ...args], { env: { ...env, ...extraEnv }, cwd: tmp });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(input);
  });
}

let passed = 0;
const ok = (msg) => { passed += 1; console.log("OK  " + msg); };

// 1) belum login: run / doctor diblokir
let r = await cli(["run", "halo"]);
assert.equal(r.code, 1);
assert.match(r.stderr, /belum login/);
r = await cli(["doctor"]);
assert.equal(r.code, 1);
assert.match(r.stdout, /FAIL\s+login akun/);
ok("belum login: run & doctor diblokir");

// 2) login device flow
r = await cli(["login", "--site", SITE, "--device", "vkagent-cli@uji", "--base-url", "https://gateway.contoh/v1", "--model", "mock-1", "--no-repl"]);
assert.equal(r.code, 0, r.stderr);
assert.match(r.stdout, /Buka di browser: https:\/\/situs-akun\.contoh\/device\?code=VK-7QK2-9XPD/);
assert.match(r.stdout, /Menunggu persetujuan/);
assert.match(r.stdout, /Login berhasil sebagai Tirta Purnomo \(@tirta\)/);
const stat = await fs.stat(cfgPath);
assert.equal(stat.mode & 0o777, 0o600, "config harus mode 600");
const cfg = JSON.parse(await fs.readFile(cfgPath, "utf8"));
assert.match(cfg.cliToken, /^vk_live_/, "token tersimpan");
assert.equal(cfg.cred, cfg.cliToken, "kredensial gateway memakai token akun");
assert.equal(cfg.account, "tirta");
ok("login: URL + kode tampil, polling sampai disetujui, token tersimpan mode 600");

// 3) whoami
r = await cli(["whoami"]);
assert.equal(r.code, 0, r.stderr);
assert.match(r.stdout, /@tirta/);
assert.match(r.stdout, /tirta@contoh\.id/);
assert.ok(!r.stdout.includes("UjiTokenUjiToken"), "token tidak boleh dicetak utuh");
ok("whoami: menampilkan akun tanpa membocorkan token");

// 4) doctor + config show mask
r = await cli(["doctor"]);
assert.equal(r.code, 0, r.stdout + r.stderr);
assert.match(r.stdout, /OK\s+login akun/);
assert.match(r.stdout, /OK\s+token akun: diterima server sebagai @tirta/);
r = await cli(["config", "show"]);
assert.ok(!r.stdout.includes("UjiTokenUjiToken"), "config show harus masking token");
ok("doctor: status login OK + config masking");

// 5) run lolos gerbang login (gagal di koneksi gateway, bukan di login)
r = await cli(["run", "halo", "--no-save"]);
assert.ok(!/belum login/.test(r.stderr), "run tidak boleh diblokir login lagi");
ok("run: lolos gerbang login");

// 5b) sesi dicabut dari web -> CLI tidak bisa masuk lagi, token lokal dibersihkan
meRevokedFrom = meCalls + 1;
r = await cli(["run", "halo", "--no-save"]);
assert.equal(r.code, 1, "run harus ditolak setelah token dicabut");
assert.match(r.stderr, /dicabut di web/i);
assert.match(r.stderr, /vkagent-cli login/);
const revokedCfg = JSON.parse(await fs.readFile(cfgPath, "utf8"));
assert.equal(revokedCfg.cliToken, "", "token lokal dihapus setelah dicabut di web");
assert.equal(revokedCfg.cred, "", "kredensial gateway ikut dibersihkan");
r = await cli(["run", "halo", "--no-save"]);
assert.equal(r.code, 1);
assert.match(r.stderr, /belum login/, "setelah dicabut, CLI minta login ulang");
ok("token dicabut di web: run diblokir + token lokal dibersihkan");

// 5c) sesi dicabut saat REPL masih terbuka -> giliran berikutnya ditolak, token dihapus
meRevokedFrom = Infinity;
r = await cli(["login", "--site", SITE, "--base-url", "https://gateway.contoh/v1", "--model", "mock-1", "--no-repl"]);
assert.equal(r.code, 0, r.stderr);
// cek awal (1 panggilan) lolos, lalu token dicabut sebelum giliran dikirim
r = await (async () => {
  const startCalls = meCalls;
  meRevokedFrom = startCalls + 2; // cek awal OK, cek giliran ditolak
  const out = await cliWithInput(["repl"], "halo\n", { VKAGENT_CLI_PLAIN: "1" });
  meRevokedFrom = Infinity;
  return out;
})();
assert.equal(r.code, 1, "repl harus berhenti dengan exit 1 setelah token dicabut");
assert.match(r.stderr, /dicabut di web/i);
const afterRepl = JSON.parse(await fs.readFile(cfgPath, "utf8"));
assert.equal(afterRepl.cliToken, "", "token lokal dihapus setelah sesi dicabut di tengah jalan");
ok("token dicabut saat REPL jalan: giliran berikutnya ditolak + token dihapus");

// 5d) server tak terjangkau: sesi tetap jalan dengan token lokal (bukan dikunci saat offline)
r = await cli(["login", "--site", SITE, "--base-url", "https://gateway.contoh/v1", "--model", "mock-1", "--no-repl"]);
assert.equal(r.code, 0, r.stderr);
r = await cli(["run", "halo", "--no-save"], { VKAGENT_CLI_SITE: "http://127.0.0.1:1" });
assert.match(r.stderr, /Peringatan: sesi belum bisa diverifikasi/);
assert.ok(!/belum login/.test(r.stderr), "offline tidak boleh dianggap dicabut");
ok("server tak terjangkau: CLI tetap jalan dengan token lokal + peringatan");

// 6) logout mencabut token
const before = revokeCalls;
r = await cli(["logout"]);
assert.equal(r.code, 0, r.stderr);
assert.equal(revokeCalls, before + 1, "logout harus memanggil /api/auth/logout");
const after = JSON.parse(await fs.readFile(cfgPath, "utf8"));
assert.equal(after.cliToken, "");
assert.equal(after.cred, "");
r = await cli(["run", "halo"]);
assert.equal(r.code, 1);
assert.match(r.stderr, /belum login/);
ok("logout: token dicabut + config bersih, run diblokir lagi");

// 7) alur ditolak & kedaluwarsa
approvedMode = "deny";
r = await cli(["login", "--site", SITE, "--no-repl"]);
assert.equal(r.code, 1);
assert.match(r.stderr, /ditolak/i);
approvedMode = "expired";
r = await cli(["login", "--site", SITE, "--no-repl"]);
assert.equal(r.code, 1);
assert.match(r.stderr, /kedaluwarsa/i);
ok("login: kode ditolak & kedaluwarsa berhenti dengan pesan jelas");

// 8) help & version
r = await cli(["help"]);
assert.match(r.stdout, /vkagent-cli login/);
assert.match(r.stdout, /whoami/);
r = await cli(["version"]);
assert.match(r.stdout.trim(), /^1\.\d+\.\d+$/);
ok("help & version memuat perintah login/whoami/logout");

// 9) default siteUrl tanpa --site / env: langsung situs dev, tidak perlu isi manual
{
  const envNoSite = { ...env, VKAGENT_CLI_HOME: path.join(tmp, "kosong"), VKAGENT_CLI_CONFIG: path.join(tmp, "kosong", "config.json") };
  delete envNoSite.VKAGENT_CLI_SITE;
  const { stdout } = await execFileP(process.execPath, [bin, "config", "show"], { env: envNoSite, cwd: tmp });
  assert.equal(JSON.parse(stdout).siteUrl, "https://vkagent-ai.vieni.my.id");
  ok("default: siteUrl = https://vkagent-ai.vieni.my.id (login tanpa --site)");
}

// 10) sesi dicabut saat terminal menganggur -> terminal keluar sendiri dengan pesan jelas
{
  approvedMode = "approve";
  r = await cli(["login", "--site", SITE, "--base-url", "https://gateway.contoh/v1", "--model", "mock-1", "--no-repl"]);
  assert.equal(r.code, 0, r.stderr);
  const startCalls = meCalls;
  meRevokedFrom = startCalls + 3; // cek awal + tik pertama lolos, tik kedua ditolak
  const out = await new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, "repl"], {
      env: { ...env, VKAGENT_CLI_PLAIN: "1", VKAGENT_CLI_SESSION_WATCH_MS: "200" },
      cwd: tmp,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    const guard = setTimeout(() => { child.kill("SIGKILL"); resolve({ code: -1, stdout, stderr }); }, 8000);
    child.on("close", (code) => { clearTimeout(guard); resolve({ code: code ?? 1, stdout, stderr }); });
    // stdin dibiarkan terbuka: pengguna cuma menganggur di prompt, tidak mengetik apa pun
  });
  meRevokedFrom = Infinity;
  assert.equal(out.code, 1, "terminal harus keluar dengan exit 1 walau tidak ada input");
  assert.match(out.stderr, /Session not found/i);
  assert.match(out.stderr, /login ulang/i);
  const watchCfg = JSON.parse(await fs.readFile(cfgPath, "utf8"));
  assert.equal(watchCfg.cliToken, "", "token lokal dibersihkan pemantau sesi");
  ok("sesi dicabut saat terminal menganggur: pesan Session not found + login ulang, exit 1");
}

// 11) unit: startSessionWatch bereaksi pada penolakan server dan sesi lokal terhapus
{
  process.env.VKAGENT_CLI_HOME = path.join(tmp, "watch-home");
  process.env.VKAGENT_CLI_CONFIG = path.join(tmp, "watch-home", "config.json");
  const { startSessionWatch } = await import("../src/repl.mjs");
  const cfgWatch = { siteUrl: SITE, cliToken: "vk_live_x", cred: "vk_live_x", cliTokenExpiresAt: "", account: "tirta" };
  const fromServer = await new Promise((resolve) => {
    const stop = startSessionWatch(cfgWatch, {
      intervalMs: 30,
      check: async () => ({ ok: false, revoked: true, reason: "sesi tidak ditemukan atau sudah dicabut di web" }),
      onRevoked: (reason, source) => resolve({ reason, source, stop }),
    });
    setTimeout(() => resolve({ reason: null, stop }), 2000);
  });
  fromServer.stop?.();
  assert.equal(fromServer.source, "server");
  assert.match(fromServer.reason, /dicabut di web/i);
  assert.equal(cfgWatch.cliToken, "", "token lokal dikosongkan pemantau");

  const fromLocal = await new Promise((resolve) => {
    const stop = startSessionWatch({ siteUrl: SITE, cliToken: "vk_live_x" }, {
      intervalMs: 30,
      check: async () => ({ ok: true }),
      localCheck: async () => "deleted",
      onRevoked: (reason, source) => resolve({ reason, source, stop }),
    });
    setTimeout(() => resolve({ reason: null, stop }), 2000);
  });
  fromLocal.stop?.();
  assert.equal(fromLocal.source, "local");
  assert.equal(fromLocal.reason, "deleted");
  delete process.env.VKAGENT_CLI_HOME;
  delete process.env.VKAGENT_CLI_CONFIG;
  ok("pemantau sesi: reaksi server + sesi lokal dihapus, token lokal dibersihkan");
}

site.close();
await fs.rm(tmp, { recursive: true, force: true });
console.log(`\nSEMUA UJI LOGIN LULUS (${passed})`);
