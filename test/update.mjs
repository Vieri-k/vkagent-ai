/**
 * Uji auto-update vkagent-ai dengan situs tiruan lokal:
 *   update --check  -> lapor versi terbaru
 *   update --auto   -> unduh .tgz, verifikasi sha256, pasang sendiri
 *   sha256 salah    -> gagal, tidak memasang
 * Jalankan: node test/update.mjs
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileP = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.join(here, "..");
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "vkagent-ai-update-test-"));

// ---- bangun paket v9.9.9 palsu (salinan paket ini dengan versi dinaikkan) ----
const buildDir = path.join(tmp, "build");
await fs.cp(pkgRoot, buildDir, {
  recursive: true,
  filter: (src) => !/node_modules|\.git|\.tgz$/.test(src),
});
const pkgJson = JSON.parse(await fs.readFile(path.join(buildDir, "package.json"), "utf8"));
pkgJson.version = "9.9.9";
await fs.writeFile(path.join(buildDir, "package.json"), JSON.stringify(pkgJson, null, 2));
const binFile = path.join(buildDir, "bin", "vkagent-ai.mjs");
const binSrc = await fs.readFile(binFile, "utf8");
await fs.writeFile(binFile, binSrc.replace(/const VERSION = "[^"]+";/, 'const VERSION = "9.9.9";'));
// Versi resmi ada di src/version.mjs -> ikut dinaikkan ke 9.9.9.
const verFile = path.join(buildDir, "src", "version.mjs");
const verSrc = await fs.readFile(verFile, "utf8");
await fs.writeFile(verFile, verSrc.replace(/CLI_VERSION = "[^"]+"/, 'CLI_VERSION = "9.9.9"'));

const { stdout: packOut } = await execFileP("npm", ["pack", "--silent"], { cwd: buildDir });
const tgzName = packOut.trim().split("\n").pop().trim();
const tgzPath = path.join(buildDir, tgzName);
const tgzBuf = await fs.readFile(tgzPath);
const sha = crypto.createHash("sha256").update(tgzBuf).digest("hex");

// ---- situs tiruan ----
let tamperSha = false;
const site = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/api/cli/latest") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        version: "9.9.9",
        tgzUrl: "/cli/vkagent-ai-9.9.9.tgz",
        sha256: tamperSha ? "0".repeat(64) : sha,
        size: tgzBuf.length,
        notes: "uji",
      })
    );
    return;
  }
  if (url.pathname === "/cli/vkagent-ai-9.9.9.tgz") {
    res.writeHead(200, { "content-type": "application/gzip", "content-length": String(tgzBuf.length) });
    res.end(tgzBuf);
    return;
  }
  res.writeHead(404).end("404");
});
await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
const siteUrl = `http://127.0.0.1:${site.address().port}`;

// salinan paket yang dipakai untuk menjalankan CLI (bukan paket asli di repo)
const runPkg = path.join(tmp, "pkg");
await fs.cp(pkgRoot, runPkg, { recursive: true, filter: (src) => !/node_modules|\.git|\.tgz$/.test(src) });
const runBin = path.join(runPkg, "bin", "vkagent-ai.mjs");
const home = path.join(tmp, "home");
const npmPrefix = path.join(tmp, "npmprefix");
await fs.mkdir(path.join(npmPrefix, "lib", "node_modules"), { recursive: true });

const env = {
  ...process.env,
  VKAGENT_AI_HOME: home,
  VKAGENT_AI_SITE: siteUrl,
  VKAGENT_AI_NO_UPDATE_CHECK: "1",
  npm_config_prefix: npmPrefix,
  npm_config_cache: path.join(tmp, "npmcache"),
};

function run(args, binPath = runBin) {
  return execFileP(process.execPath, [binPath, ...args], { env, timeout: 120000 }).then(
    (r) => ({ code: 0, stdout: r.stdout, stderr: r.stderr }),
    (e) => ({ code: e.code || 1, stdout: e.stdout || "", stderr: e.stderr || "" })
  );
}

let pass = 0;
let fail = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log("PASS  " + name);
    pass += 1;
  } catch (err) {
    console.log("FAIL  " + name + " :: " + err.message);
    fail += 1;
  }
}

await test("update --check melaporkan versi terbaru", async () => {
  const r = await run(["update", "--check"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /terpasang: v1\.\d+\.\d+/);
  assert.match(r.stdout, /versi terbaru di server: v9\.9\.9/);
  assert.match(r.stdout, /Update tersedia: v9\.9\.9/);
});

await test("cache cek harian dibuat di ~/.vkagent-ai/update-check.json", async () => {
  const raw = JSON.parse(await fs.readFile(path.join(home, "update-check.json"), "utf8"));
  assert.equal(raw.latest.version, "9.9.9");
  assert.equal(raw.siteUrl, siteUrl);
});

await test("sha256 salah -> gagal, tidak memasang", async () => {
  tamperSha = true;
  const r = await run(["update", "--auto"]);
  tamperSha = false;
  assert.equal(r.code, 1);
  assert.match(r.stderr, /sha256 paket tidak cocok/);
  await assert.rejects(fs.access(path.join(npmPrefix, "lib", "node_modules", "vkagent-ai")));
});

await test("update --auto memasang v9.9.9", async () => {
  const r = await run(["update", "--auto"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /OK {2}v9\.9\.9 terpasang \(npm\)/);
  const installedBin = path.join(npmPrefix, "lib", "node_modules", "vkagent-ai", "bin", "vkagent-ai.mjs");
  await fs.access(installedBin);
  const v = await execFileP(process.execPath, [installedBin, "version"], { env: { ...env, VKAGENT_AI_HOME: path.join(tmp, "home2") } });
  assert.equal(v.stdout.trim(), "9.9.9");
});

await test("update kedua: sudah versi terbaru", async () => {
  const installedBin = path.join(npmPrefix, "lib", "node_modules", "vkagent-ai", "bin", "vkagent-ai.mjs");
  const r = await run(["update", "--auto"], installedBin);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Sudah versi terbaru/);
});

await test("CLI ketinggalan versi: perintah diblokir dengan pesan update", async () => {
  const r = await run(["run", "halo"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Update tersedia — silakan perbarui vkagent-cli pada device Anda/);
  assert.match(r.stderr, /vkagent-ai update/);
  assert.doesNotMatch(r.stdout, /halo/);
});

await test("versi terpasang (1.1.3) < 9.9.9 terdeteksi lebih lama", async () => {
  const { isNewer } = await import("../src/update.mjs");
  assert.equal(isNewer("9.9.9", "1.1.3"), true);
  assert.equal(isNewer("1.1.3", "1.1.3"), false);
  assert.equal(isNewer("1.1.2", "1.1.3"), false);
  assert.equal(isNewer("1.10.0", "1.9.9"), true);
});

site.close();
console.log(`\nHasil: ${pass} lulus, ${fail} gagal`);
if (fail) process.exit(1);
