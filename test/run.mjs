/**
 * Uji end-to-end vkagent-cli tanpa API luar:
 *   1) mock upstream OpenAI-compatible (SSE stream + tool_calls)
 *   2) init -> config mode 600
 *   3) run  -> tool write_file + edit_file + grep, file benar-benar berubah
 *   4) exec --json -> NDJSON event (delta, tool, tool_result, final)
 *   5) sessions list/show -> sesi tersimpan
 *   6) schema, doctor, config masking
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
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "vkagent-cli-test-"));
const cfgPath = path.join(tmp, "config.json");
const home = path.join(tmp, "home");
const projectDir = path.join(tmp, "proyek");
await fs.mkdir(projectDir, { recursive: true });
let upstreamCalls = 0;

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

function sseToolCall(res, name, args) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const call = { index: 0, id: "call_" + name, type: "function", function: { name, arguments: "" } };
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { role: "assistant", tool_calls: [call] } }] })}\n\n`);
  const half = Math.ceil(args.length / 2);
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(0, half) } }] } }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(half) } }] } }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

function sseText(res, text) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { role: "assistant", content: text.slice(0, 10) } }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(10) } }] })}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

const upstream = http.createServer(async (req, res) => {
  const body = await readJson(req);
  upstreamCalls += 1;
  const history = body.messages || [];
  const toolMsgCount = history.filter((m) => m.role === "tool").length;

  if (toolMsgCount === 0) {
    return sseToolCall(res, "write_file", JSON.stringify({ path: "app.js", content: "const nilai = 1;\nexport default nilai;\n" }));
  }
  if (toolMsgCount === 1) {
    return sseToolCall(res, "edit_file", JSON.stringify({ path: "app.js", oldText: "const nilai = 1;", newText: "const nilai = 2;" }));
  }
  if (toolMsgCount === 2) {
    return sseToolCall(res, "bash", JSON.stringify({ command: "cat app.js" }));
  }
  return sseText(res, "Selesai: app.js dibuat dan nilainya diubah ke 2.");
});

await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${upstream.address().port}/v1`;

const env = { ...process.env, VKAGENT_CLI_CONFIG: cfgPath, VKAGENT_CLI_HOME: home };
// stdin selalu ditutup (EOF) supaya perintah yang membuka REPL (mis. `continue`) tidak menggantung.
const cli = (args, extra = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], { env, ...extra, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr, code });
      else reject(Object.assign(new Error(`vkagent-cli ${args.join(" ")} keluar dengan kode ${code}`), { stdout, stderr, code }));
    });
  });

// 1) init
await cli(["init", "--base-url", baseUrl, "--key", "uji-kredensial-456", "--model", "mock-1", "--workdir", projectDir]);
const stat = await fs.stat(cfgPath);
assert.equal(stat.mode & 0o777, 0o600, "config harus mode 600");
console.log("OK  init: config tertulis, mode 600");

// 1b) login akun (stub /api/auth/me): run/exec/doctor wajib login
const authStub = http.createServer((req, res) => {
  if (req.url === "/api/auth/me") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      user: { id: 1, username: "uji", email: "uji@contoh.id", displayName: "Uji", role: "member" },
      auth: { kind: "cli", label: "uji" },
    }));
    return;
  }
  if (req.url === "/api/auth/logout" && req.method === "POST") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(404).end();
});
await new Promise((resolve) => authStub.listen(0, "127.0.0.1", resolve));
await cli(["config", "set", "siteUrl", `http://127.0.0.1:${authStub.address().port}`]);
await cli(["config", "set", "cliToken", "vk_live_uji_token_lokal"]);
console.log("OK  login: token akun tersimpan (stub)");

// 2) doctor
const doctor = (await cli(["doctor"])).stdout;
assert.match(doctor, /OK\s+config ada/);
assert.match(doctor, /OK\s+workdir/);
console.log("OK  doctor: cek lokal lulus");

// 3) run satu kali dengan stream + 3 tool
const run = await cli(["run", "buat app.js lalu ubah nilainya jadi 2", "--verbose"]);
assert.match(run.stdout, /Selesai: app\.js dibuat dan nilainya diubah ke 2\./);
const made = await fs.readFile(path.join(projectDir, "app.js"), "utf8");
assert.equal(made, "const nilai = 2;\nexport default nilai;\n");
console.log("OK  run: write_file + edit_file + bash jalan, file sesuai");

// 4) exec --json => NDJSON
const exec = await cli(["exec", "cek app.js", "--json", "--quiet", "--no-save"]);
const events = exec.stdout.trim().split("\n").map((l) => JSON.parse(l));
const types = new Set(events.map((e) => e.type));
for (const t of ["delta", "tool", "tool_result", "final"]) assert.ok(types.has(t), `event ${t} harus ada`);
const toolNames = events.filter((e) => e.type === "tool").map((e) => e.name);
assert.ok(toolNames.includes("write_file") && toolNames.includes("edit_file"));
assert.ok(events.at(-1).type === "final");
console.log("OK  exec --json: NDJSON berisi delta/tool/tool_result/final (" + events.length + " event)");

// 5) sesi tersimpan
const sessionsRaw = (await cli(["sessions", "list"])).stdout.trim();
assert.ok(/\(9 pesan\)|\(7 pesan\)|\(8 pesan\)/.test(sessionsRaw) || sessionsRaw.length > 10, "sesi run harus tercatat");
const sid = sessionsRaw.split(/\s+/)[0];
const shown = (await cli(["sessions", "show", sid])).stdout;
assert.match(shown, /user:/);
await cli(["sessions", "rm", sid]);
console.log("OK  sessions: list, show, rm jalan");

// 5b) lanjutkan sesi TERTENTU: --session <id> [continue|run]
await cli(["run", "sesi untuk diuji lanjut", "--quiet"]);
const list2 = (await cli(["sessions", "list"])).stdout;
assert.match(list2, /Lanjutkan sesi: vkagent-cli --session <id> continue/);
const sid2 = list2.split(/\s+/)[0];
const sesiBefore = JSON.parse(await fs.readFile(path.join(home, "sessions", sid2 + ".json"), "utf8"));
const cont = await cli(["--session", sid2.slice(0, 8), "continue"]);
assert.match(cont.stdout, new RegExp(`Melanjutkan sesi ${sid2}`), "continue --session harus membuka sesi itu");
await cli(["run", "tambahan di sesi lama", "--quiet", "--session", sid2]);
const sesiAfter = JSON.parse(await fs.readFile(path.join(home, "sessions", sid2 + ".json"), "utf8"));
assert.ok(sesiAfter.messages.length > sesiBefore.messages.length, "riwayat sesi lama harus bertambah, bukan bikin sesi baru");
console.log("OK  --session <id>: continue (potongan id) + run memakai riwayat sesi yang sama");
const missing = await cli(["--session", "20990101-000000-zzzz", "continue"]).then(() => null, (e) => e);
assert.ok(missing && /tidak ditemukan/.test(missing.stderr), "id sesi salah harus ditolak jelas");
// potongan id dianggap ambigu hanya kalau ada >1 sesi yang cocok
await cli(["run", "sesi kedua untuk uji ambigu", "--quiet"]);
const allIds = (await cli(["sessions", "list"]))
  .stdout.split("\n")
  .filter((l) => /^\d{8}-\d{6}-/.test(l))
  .map((l) => l.split(/\s+/)[0]);
assert.ok(allIds.length >= 2, "butuh minimal 2 sesi untuk uji potongan ambigu");
let prefixLen = 0;
while (allIds.every((x) => x[prefixLen] && x[prefixLen] === allIds[0][prefixLen])) prefixLen++;
const ambig = await cli(["--session", allIds[0].slice(0, prefixLen), "continue"]).then(() => null, (e) => e);
assert.ok(ambig && /cocok dengan/.test(ambig.stderr) && ambig.code === 2, "potongan id ambigu ditolak (exit 2)");
console.log("OK  --session salah/ambigu ditolak dengan pesan jelas");

// 6) schema + config masking
const schema = JSON.parse((await cli(["schema"])).stdout);
const names = schema.tools.map((t) => t.function.name);
assert.deepEqual(names.sort(), ["bash", "edit_file", "grep", "list_dir", "read_file", "write_file"]);
const shownCfg = JSON.parse((await cli(["config", "show"])).stdout);
assert.ok(!shownCfg.cred.includes("uji-kredensial"), "kredensial harus termasking");
await cli(["config", "set", "maxSteps", "9"]);
const after = JSON.parse((await cli(["config", "show"])).stdout);
assert.equal(after.maxSteps, 9);
console.log("OK  schema: 6 tool terdaftar; config: masking + set maxSteps");

// 7) policy ask tanpa TTY => tool ditolak, tidak ada file baru
const ask = await cli(["run", "tulis file rahasia", "--ask", "--no-save", "--quiet", "--json"]);
const askEvents = ask.stdout.trim().split("\n").map((l) => JSON.parse(l));
const denied = askEvents.find((e) => e.type === "tool_result" && e.ok === false);
assert.ok(denied, "policy ask di non-TTY harus menolak tool");
await assert.rejects(fs.readFile(path.join(projectDir, "app.js"), "utf8").then(() => fs.access(path.join(projectDir, "rahasia.txt"))));
console.log("OK  policy ask: tool ditolak di non-TTY");

// 8) regresi keamanan: symlink escape, file kredensial, bypass deny-list, $ literal, stdin pipe
const { execTool } = await import("../src/tools.mjs");
const sec = path.join(tmp, "sec");
const luar = path.join(tmp, "luar");
await fs.mkdir(sec, { recursive: true });
await fs.mkdir(luar, { recursive: true });
await fs.symlink(luar, path.join(sec, "outlink"));
await fs.writeFile(path.join(sec, ".env"), "SECRET=nilai-rahasia\n");
await fs.writeFile(path.join(sec, "credentials.txt"), "password=rahasia\n");
const sctx = { workdir: sec, allowBash: true };

// BUG-01: symlink keluar workdir ditolak untuk baca & tulis
assert.match(await execTool("write_file", { path: "outlink/pwn.txt", content: "tembus" }, sctx), /^error: .*di luar workdir/);
await assert.rejects(fs.access(path.join(luar, "pwn.txt")));
assert.match(await execTool("list_dir", { path: "outlink" }, sctx), /^error: .*di luar workdir/);
console.log("OK  BUG-01: symlink keluar workdir ditolak (baca & tulis)");

// BUG-02: file kredensial ditolak di semua tool
for (const p of [".env", "credentials.txt"]) {
  assert.match(await execTool("read_file", { path: p }, sctx), /^error: .*kredensial/);
  assert.match(await execTool("grep", { pattern: "a", path: p }, sctx), /^error: .*kredensial/);
  assert.match(await execTool("edit_file", { path: p, oldText: "a", newText: "b" }, sctx), /^error: .*kredensial/);
}
assert.equal(await execTool("grep", { pattern: "rahasia" }, sctx), "(tidak ada yang cocok)");
assert.match(await execTool("read_file", { path: ".env.example" }, sctx), /error/); // tidak ada file, tapi bukan alasan kredensial
console.log("OK  BUG-02: .env & credentials.txt ditolak di read_file/grep/edit_file");

// BUG-04: bypass deny-list bash dengan spasi/kutip
for (const cmd of ["cat .env", 'cat ".env"', "less .env", "cp .env x"]) {
  assert.match(await execTool("bash", { command: cmd }, sctx), /^error: perintah ditolak/);
}
console.log("OK  BUG-04: deny-list .env tidak bisa di-bypass spasi/kutip");

// BUG-05: newText dengan $ disisipkan literal
await fs.writeFile(path.join(sec, "harga.js"), "harga = 100;\n");
assert.match(await execTool("edit_file", { path: "harga.js", oldText: "100", newText: "$& $& $$" }, sctx), /^OK:/);
assert.equal(await fs.readFile(path.join(sec, "harga.js"), "utf8"), "harga = $& $& $$;\n");
console.log("OK  BUG-05: newText dengan $& / $$ disisipkan literal");

// BUG-03: prompt dari stdin non-TTY
const piped = await new Promise((resolve) => {
  const child = execFile(process.execPath, [bin, "exec", "--json", "--quiet", "--no-save"], { env });
  const chunks = [];
  child.stdout.on("data", (c) => chunks.push(String(c)));
  child.stdin.end("cek stdin pipe");
  child.on("close", (code) => resolve({ code, out: chunks.join("") }));
});
assert.equal(piped.code, 0, "stdin pipe harus jalan, bukan crash");
assert.ok(piped.out.trim().length > 0 && JSON.parse(piped.out.trim().split("\n").at(-1)).type === "final");
console.log("OK  BUG-03: prompt dari stdin non-TTY dijalankan (exit 0)");

// 9) uninstall per perangkat: tanpa --yes di non-TTY ditolak (exit 2), lalu --yes mencabut token + hapus data
const unNoYes = await cli(["uninstall"]).then(
  (r) => ({ code: 0, out: r.stdout + r.stderr }),
  (e) => ({ code: e.code, out: String(e.stdout || "") + String(e.stderr || "") })
);
assert.equal(unNoYes.code, 2, "uninstall tanpa --yes di non-TTY harus ditolak (exit 2)");
assert.ok(await fs.stat(cfgPath).then(() => true), "config harus masih ada setelah uninstall ditolak");

const unKeep = await cli(["uninstall", "--yes", "--keep-data"]);
assert.match(unKeep.stdout, /token perangkat dicabut di server/);
assert.ok(await fs.stat(cfgPath).then(() => true), "--keep-data harus mempertahankan config");

const unFull = await cli(["uninstall", "--yes"]);
assert.match(unFull.stdout, /npm uninstall -g vkagent-cli/);
await assert.rejects(fs.access(cfgPath), "config harus terhapus setelah uninstall");
await assert.rejects(fs.access(path.join(home, "sessions")), "folder sesi harus terhapus setelah uninstall");
console.log("OK  uninstall: tanpa --yes ditolak (2), --keep-data cabut token saja, --yes hapus config + sesi");

// 9b) uninstall --purge saat npm global milik root (EACCES): pesan harus menunjuk sudo + hapus manual
const fakeBin = path.join(tmp, "fake-bin");
await fs.mkdir(fakeBin, { recursive: true });
await fs.writeFile(
  path.join(fakeBin, "npm"),
  [
    "#!/bin/sh",
    'if [ "$1" = "root" ]; then echo /usr/lib/node_modules; exit 0; fi',
    'if [ "$1" = "prefix" ]; then echo /usr; exit 0; fi',
    'echo "npm error code EACCES" >&2',
    'echo "npm error syscall rename" >&2',
    'echo "npm error Error: EACCES: permission denied, rename /usr/lib/node_modules/vkagent-cli" >&2',
    "exit 1",
  ].join("\n") + "\n",
  { mode: 0o755 }
);
const unPerm = await cli(["uninstall", "--yes", "--purge"], { env: { ...env, PATH: fakeBin + ":" + process.env.PATH } }).then(
  (r) => ({ code: 0, out: r.stdout + r.stderr }),
  (e) => ({ code: e.code, out: String(e.stdout || "") + String(e.stderr || "") })
);
assert.equal(unPerm.code, 1, "purge gagal karena EACCES harus keluar 1");
assert.match(unPerm.out, /sudo npm uninstall -g vkagent-cli/, "pesan harus menyarankan sudo npm uninstall");
assert.match(unPerm.out, /sudo rm -rf \/usr\/lib\/node_modules\/vkagent-cli/, "pesan harus memberi path hapus manual");
console.log("OK  uninstall --purge EACCES: pesan menunjuk sudo npm uninstall + hapus manual (exit 1)");

console.log(`\nSEMUA UJI LULUS (${upstreamCalls} panggilan upstream)`);
upstream.close();
authStub.close();
await fs.rm(tmp, { recursive: true, force: true });
