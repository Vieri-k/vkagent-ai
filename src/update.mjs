// Auto-update vkagent-cli: cek versi terbaru di situs akun, unduh .tgz, pasang sendiri.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { HOME_DIR } from "./config.mjs";

const execFileP = promisify(execFile);
const CHECK_FILE = path.join(HOME_DIR, "update-check.json");
const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CHECK_TTL_MS = 24 * 60 * 60 * 1000;

export function parseSemver(version) {
  const m = String(version || "").trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewer(latest, current) {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

async function readCache() {
  try {
    const raw = JSON.parse(await fs.readFile(CHECK_FILE, "utf8"));
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

async function writeCache(data) {
  await fs.mkdir(HOME_DIR, { recursive: true }).catch(() => {});
  await fs.writeFile(CHECK_FILE, JSON.stringify(data, null, 2) + "\n", "utf8").catch(() => {});
}

/**
 * Ambil metadata rilis terbaru dari situs akun: GET <siteUrl>/api/cli/latest
 * Bentuk jawaban: { ok, version, tgzUrl, sha256, size, notes, releasedAt }
 */
export async function fetchLatest(siteUrl, { timeoutMs = 4000 } = {}) {
  const base = String(siteUrl || "").replace(/\/+$/, "");
  if (!base) throw new Error("siteUrl kosong");
  const res = await fetch(`${base}/api/cli/latest`, {
    headers: { accept: "application/json", "user-agent": "vkagent-cli" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`situs menjawab HTTP ${res.status}`);
  const data = await res.json();
  if (!data || !data.version) throw new Error("jawaban server tidak berisi versi");
  const tgzUrl = String(data.tgzUrl || "").startsWith("http") ? String(data.tgzUrl) : `${base}${String(data.tgzUrl || "")}`;
  return {
    version: String(data.version),
    tgzUrl,
    sha256: String(data.sha256 || ""),
    size: Number(data.size) || 0,
    notes: String(data.notes || ""),
    releasedAt: String(data.releasedAt || ""),
  };
}

/**
 * Cek versi terbaru dengan cache harian (hemat: maksimal 1 request per 24 jam per situs).
 * Hasil: { latest, updateAvailable, cached, error }
 */
export async function checkUpdate({ siteUrl, currentVersion, cacheMs = CHECK_TTL_MS, force = false, timeoutMs = 4000 } = {}) {
  const base = String(siteUrl || "").replace(/\/+$/, "");
  const cache = await readCache();
  const fresh = cache.latest && cache.siteUrl === base && Date.now() - Date.parse(cache.checkedAt || 0) < cacheMs;
  if (fresh && !force) {
    return { latest: cache.latest, updateAvailable: isNewer(cache.latest.version, currentVersion), cached: true };
  }
  try {
    const latest = await fetchLatest(base, { timeoutMs });
    await writeCache({ checkedAt: new Date().toISOString(), siteUrl: base, latest });
    return { latest, updateAvailable: isNewer(latest.version, currentVersion), cached: false };
  } catch (err) {
    // Offline / server belum punya rilis: pakai cache lama kalau ada, jangan ganggu perintah utama.
    if (cache.latest && cache.siteUrl === base) {
      return { latest: cache.latest, updateAvailable: isNewer(cache.latest.version, currentVersion), cached: true, error: err.message };
    }
    return { latest: null, updateAvailable: false, cached: false, error: err.message };
  }
}

export async function downloadTgz(url, { destDir, timeoutMs = 60000 } = {}) {
  const dir = destDir || (await fs.mkdtemp(path.join(os.tmpdir(), "vkagent-cli-update-")));
  const fileName = path.basename(new URL(url).pathname) || "vkagent-cli.tgz";
  const dest = path.join(dir, fileName);
  const res = await fetch(url, {
    headers: { "user-agent": "vkagent-cli" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`unduhan gagal: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error("paket kosong");
  await fs.writeFile(dest, buf);
  return { path: dest, size: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") };
}

async function npmGlobalPrefix() {
  const { stdout } = await execFileP("npm", ["prefix", "-g"], { timeout: 20000 });
  return String(stdout || "").trim();
}

async function canWrite(dir) {
  try {
    await fs.access(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

// Pasang tanpa npm: ekstrak .tgz lalu salin isi package/ menimpa folder paket yang sedang jalan.
async function selfReplace(tgzPath) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "vkagent-cli-extract-"));
  await execFileP("tar", ["-xzf", tgzPath, "-C", tmp], { timeout: 60000 });
  const src = path.join(tmp, "package");
  await fs.access(src);
  for (const entry of await fs.readdir(src)) {
    await fs.cp(path.join(src, entry), path.join(PKG_ROOT, entry), { recursive: true, force: true });
  }
  await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
}

/**
 * Pasang paket .tgz yang sudah diunduh.
 * Urutan: npm install -g -> timpa folder paket sendiri -> sudo npm install -g (kalau TTY).
 * Hasil: { ok, method, message }
 */
export async function installTgz(tgzPath, { allowSudo = Boolean(process.stdin.isTTY) } = {}) {
  const prefix = await npmGlobalPrefix().catch(() => "");
  if (prefix && (await canWrite(path.join(prefix, "lib", "node_modules"))) ) {
    try {
      await execFileP("npm", ["install", "-g", tgzPath, "--no-audit", "--no-fund"], { timeout: 180000 });
      return { ok: true, method: "npm", message: `npm install -g ${tgzPath}` };
    } catch (err) {
      // lanjut ke cara lain di bawah
    }
  }
  if (await canWrite(PKG_ROOT)) {
    try {
      await selfReplace(tgzPath);
      return { ok: true, method: "self-replace", message: `isi paket ditimpa di ${PKG_ROOT}` };
    } catch (err) {
      // lanjut ke sudo
    }
  }
  if (allowSudo) {
    try {
      await execFileP("sudo", ["npm", "install", "-g", tgzPath, "--no-audit", "--no-fund"], { timeout: 180000 });
      return { ok: true, method: "sudo-npm", message: `sudo npm install -g ${tgzPath}` };
    } catch (err) {
      return { ok: false, method: "sudo-npm", message: err.message };
    }
  }
  return {
    ok: false,
    method: "none",
    message: `tidak punya izin menulis paket global (${PKG_ROOT}). Jalankan: sudo npm install -g ${tgzPath}`,
  };
}

export async function clearUpdateCache() {
  await fs.rm(CHECK_FILE, { force: true }).catch(() => {});
}
