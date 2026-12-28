/**
 * Uji end-to-end vkagent-ai tanpa API luar:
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
const bin = path.join(here, "..", "bin", "vkagent-ai.mjs");
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "vkagent-ai-test-"));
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

function sseToolCalls(res, calls) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const first = calls.map((c, i) => ({ index: i, id: `call_${c.name}_${i + 1}`, type: "function", function: { name: c.name, arguments: "" } }));
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { role: "assistant", tool_calls: first } }] })}\n\n`);
  const second = calls.map((c, i) => ({ index: i, function: { arguments: c.args } }));
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: second } }] })}\n\n`);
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

let lastBody = null;
const upstream = http.createServer(async (req, res) => {
  const body = await readJson(req);
  lastBody = body;
  upstreamCalls += 1;
  const history = body.messages || [];
  const toolMsgCount = history.filter((m) => m.role === "tool").length;
  const lastUser = [...history].reverse().find((m) => m.role === "user" && typeof m.content === "string")?.content || "";
  const sys = history.find((m) => m.role === "system")?.content || "";

  if (!body.tools) return sseText(res, "RINGKASAN-UJI: riwayat diringkas jadi catatan singkat.");
  if (/cek aturan AGENTS/.test(lastUser)) {
    return sseText(res, "AGENTS=" + (/ATURAN-PROYEK-UJI/.test(sys) ? "ada" : "tidak"));
  }
  if (/cek skills/.test(lastUser)) {
    return sseText(res, "SKILLS=" + (/git-commit/.test(sys) && /lokal/.test(sys) ? "ada" : "tidak") + "|BODY=" + (/LANGKAH-SKILL-UJI/.test(sys) ? "ada" : "tidak"));
  }
  if (/cek memori/.test(lastUser)) {
    return sseText(res, "MEMORI=" + (/FAKTA-MEMORI-UJI/.test(sys) ? "ada" : "tidak"));
  }
  if (/uji skill read/.test(lastUser)) {
    const toolMsgs = history.filter((m) => m.role === "tool");
    if (!toolMsgs.length) return sseToolCall(res, "skill", JSON.stringify({ action: "read", name: "git-commit" }));
    return sseText(res, "skill dibaca: " + (/LANGKAH-SKILL-UJI/.test(toolMsgs.at(-1).content || "") ? "ya" : "tidak"));
  }
  if (/uji gambar/.test(lastUser)) {
    const toolMsgs = history.filter((m) => m.role === "tool");
    if (!toolMsgs.length) return sseToolCall(res, "read_image", JSON.stringify({ path: "kotak.png" }));
    return sseText(res, "gambar oke");
  }
  if (/uji ringkasan/.test(lastUser)) {
    return sseText(res, "ringkasan oke");
  }
  if (/uji paralel/.test(lastUser)) {
    const toolMsgs = history.filter((m) => m.role === "tool");
    if (!toolMsgs.length) {
      return sseToolCalls(res, [
        { name: "write_file", args: JSON.stringify({ path: "par-a.txt", content: "A" }) },
        { name: "write_file", args: JSON.stringify({ path: "par-b.txt", content: "B" }) },
      ]);
    }
    return sseText(res, "paralel selesai");
  }
  if (/uji todo/.test(lastUser)) {
    const toolMsgs = history.filter((m) => m.role === "tool");
    if (!toolMsgs.length) return sseToolCall(res, "todo", JSON.stringify({ action: "add", text: "langkah uji" }));
    return sseText(res, "TODO_SIMPAN");
  }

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

const env = { ...process.env, VKAGENT_AI_CONFIG: cfgPath, VKAGENT_AI_HOME: home };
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
      else reject(Object.assign(new Error(`vkagent-ai ${args.join(" ")} keluar dengan kode ${code}`), { stdout, stderr, code }));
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
assert.match(list2, /Lanjutkan sesi: vkagent-ai --session <id> continue/);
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
assert.deepEqual(names.sort(), ["bash", "edit_file", "glob", "grep", "list_dir", "memory_list", "memory_read", "memory_save", "read_file", "read_image", "skill", "todo", "web_fetch", "web_search", "write_file"]);
const shownCfg = JSON.parse((await cli(["config", "show"])).stdout);
assert.ok(!shownCfg.cred.includes("uji-kredensial"), "kredensial harus termasking");
await cli(["config", "set", "maxSteps", "9"]);
const after = JSON.parse((await cli(["config", "show"])).stdout);
assert.equal(after.maxSteps, 9);
console.log("OK  schema: 15 tool terdaftar; config: masking + set maxSteps");

// 6b) AGENTS.md terbaca otomatis dan masuk system prompt
await fs.writeFile(path.join(projectDir, "AGENTS.md"), "# Aturan proyek\nATURAN-PROYEK-UJI: jawab singkat.\n");
const agentsRun = await cli(["run", "cek aturan AGENTS", "--no-save"]);
assert.match(agentsRun.stdout, /AGENTS=ada/, "AGENTS.md harus masuk system prompt");
console.log("OK  AGENTS.md: dibaca dari workdir dan disisipkan ke system prompt");

// 6c) eksekusi tool paralel dalam satu langkah + urutan tool_call_id
await cli(["run", "uji paralel", "--quiet", "--no-save"]);
assert.equal(await fs.readFile(path.join(projectDir, "par-a.txt"), "utf8"), "A");
assert.equal(await fs.readFile(path.join(projectDir, "par-b.txt"), "utf8"), "B");
const parallelToolMsgs = (lastBody?.messages || []).filter((m) => m.role === "tool");
assert.deepEqual(parallelToolMsgs.map((m) => m.tool_call_id), ["call_write_file_1", "call_write_file_2"], "pesan tool harus urut sesuai tool_call_id");
console.log("OK  paralel: dua tool dalam satu langkah jalan, urutan tool_call_id tetap");

// 6d) todo tersimpan di session.json
await cli(["run", "uji todo", "--quiet"]);
const sessFiles = (await fs.readdir(path.join(home, "sessions"))).filter((f) => f.endsWith(".json"));
let todoSaved = false;
for (const f of sessFiles) {
  const raw = JSON.parse(await fs.readFile(path.join(home, "sessions", f), "utf8"));
  if (Array.isArray(raw.todos) && raw.todos.some((t) => t.text === "langkah uji")) todoSaved = true;
}
assert.ok(todoSaved, "todo harus tersimpan di session.json");
console.log("OK  todo: add tersimpan di session.json");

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

// 8b) tool baru: glob (hormati .gitignore + kredensial), todo, web_fetch, web_search
await fs.mkdir(path.join(sec, "src"), { recursive: true });
await fs.mkdir(path.join(sec, "abaikan"), { recursive: true });
await fs.writeFile(path.join(sec, ".gitignore"), "abaikan/\n*.log\n");
await fs.writeFile(path.join(sec, "src", "a.js"), "export const a = 1;\n");
await fs.writeFile(path.join(sec, "src", "b.txt"), "b\n");
await fs.writeFile(path.join(sec, "abaikan", "c.js"), "c\n");
await fs.writeFile(path.join(sec, "debug.log"), "log\n");
const globbed = await execTool("glob", { pattern: "**/*.js" }, sctx);
assert.match(globbed, /src\/a\.js/);
assert.ok(!/abaikan\/c\.js/.test(globbed), ".gitignore harus dihormati");
assert.ok(!/\.env/.test(globbed), "file kredensial tidak boleh muncul di glob");
assert.equal(await execTool("glob", { pattern: "*.log" }, sctx), "(tidak ada file yang cocok)");
console.log("OK  glob: pola file jalan, .gitignore + file kredensial dihormati");

const todoStore = { items: [] };
assert.match(await execTool("todo", { action: "add", text: "langkah satu" }, { ...sctx, todoStore }), /^OK: todo #1/);
assert.match(await execTool("todo", { action: "toggle", id: 1 }, { ...sctx, todoStore }), /selesai/);
const todoList = await execTool("todo", { action: "list" }, { ...sctx, todoStore });
assert.match(todoList, /\[x\] #1 langkah satu/);
console.log("OK  todo: add/toggle/list jalan");

const blockedUrls = [
  "http://127.0.0.1/",
  "http://localhost:8080/",
  "http://10.0.0.5/",
  "http://172.16.0.1/",
  "http://172.31.255.1/",
  "http://192.168.1.1/",
  "http://169.254.169.254/latest/meta-data",
  "http://[::1]/",
  "file:///etc/passwd",
  "ftp://contoh.id/",
];
for (const u of blockedUrls) {
  assert.match(await execTool("web_fetch", { url: u }, sctx), /^error: /, `web_fetch harus menolak ${u}`);
}
assert.match(await execTool("web_search", { query: "node 22" }, { ...sctx, cfg: { searchProvider: "tavily", searchApiKey: "" } }), /nonaktif/);

const searchStub = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ results: [{ title: "Dokumentasi Node", url: "https://nodejs.org/docs", content: "Node 22 LTS" }] }));
  });
});
await new Promise((resolve) => searchStub.listen(0, "127.0.0.1", resolve));
const searchOut = await execTool(
  "web_search",
  { query: "node 22 lts" },
  {
    ...sctx,
    cfg: { searchProvider: "tavily", searchApiKey: "RAHASIA-KEY-UJI", searchEndpoint: `http://127.0.0.1:${searchStub.address().port}/search` },
  }
);
searchStub.close();
assert.match(searchOut, /Dokumentasi Node/);
assert.ok(!searchOut.includes("RAHASIA-KEY-UJI"), "API key tidak boleh muncul di output tool");
console.log("OK  web_fetch: alamat internal ditolak; web_search: nonaktif tanpa key, jalan dengan key tanpa bocor");

// 8c) P1 skills: SKILL.md dari ~/.vkagent-ai/skills + <workdir>/.vkagent-ai/skills, ringkas di prompt, isi on-demand
await fs.mkdir(path.join(home, "skills", "git-commit"), { recursive: true });
await fs.writeFile(
  path.join(home, "skills", "git-commit", "SKILL.md"),
  ["---", "name: git-commit", "description: Alur commit rapi (cek diff, pesan, tanpa file sensitif).", "---", "", "# Git Commit", "LANGKAH-SKILL-UJI: jalankan git diff lalu commit.", ""].join("\n")
);
await fs.mkdir(path.join(projectDir, ".vkagent-ai", "skills", "lokal"), { recursive: true });
await fs.writeFile(
  path.join(projectDir, ".vkagent-ai", "skills", "lokal", "SKILL.md"),
  ["---", "name: lokal", "description: Skill khusus proyek uji.", "---", "", "Isi skill lokal.", ""].join("\n")
);
const skillsRun = await cli(["run", "cek skills", "--no-save"]);
assert.match(skillsRun.stdout, /SKILLS=ada\|BODY=tidak/, "daftar skill (nama+deskripsi) harus di system prompt, isi lengkap tidak di-dump");
const skillRead = await cli(["run", "uji skill read", "--no-save"]);
assert.match(skillRead.stdout, /skill dibaca: ya/, "tool skill action=read harus memuat isi SKILL.md");
const skillCtx = { ...sctx, workdir: projectDir, skillDir: path.join(home, "skills") };
const skillListOut = await execTool("skill", { action: "list" }, skillCtx);
assert.match(skillListOut, /git-commit/);
assert.match(skillListOut, /lokal/);
for (const bad of ["../.ssh", "credentials.txt", ".env", "..", "a/b"]) {
  assert.match(await execTool("skill", { action: "read", name: bad }, skillCtx), /^error: /, `nama skill ${bad} harus ditolak`);
}
console.log("OK  skills: daftar ringkas di prompt, isi on-demand, guard nama kredensial/traversal ditolak");

// 8d) P1 memory: memory_save/list/read + ringkasan di system prompt (maks ~2 KB)
const memDir = path.join(tmp, "memori-uji");
const memCtx = { ...sctx, memoryDir: memDir };
assert.match(await execTool("memory_save", { name: "proyek", content: "Proyek ini memakai Node 22 dan npm test." }, memCtx), /^OK: memori proyek\.md disimpan/);
assert.match(await execTool("memory_save", { name: "proyek", content: "Proyek ini memakai Node 22 dan npm test." }, memCtx), /sudah ada di memori/);
assert.match(await execTool("memory_list", {}, memCtx), /proyek\.md/);
assert.match(await execTool("memory_read", { name: "proyek" }, memCtx), /Node 22/);
assert.match(await execTool("memory_save", { name: "proyek", content: "Fakta pengganti.", mode: "replace" }, memCtx), /^OK:/);
assert.equal((await execTool("memory_read", { name: "proyek" }, memCtx)).includes("Node 22"), false);
for (const bad of ["../.ssh", "credentials.txt", ".env", "a/b"]) {
  assert.match(await execTool("memory_save", { name: bad, content: "x" }, memCtx), /^error: /, `nama memori ${bad} harus ditolak`);
}
const { memorySummary } = await import("../src/memory.mjs");
await fs.writeFile(path.join(memDir, "besar.md"), "FAKTA ".repeat(2000));
const memSum = await memorySummary({ memoryDir: memDir });
assert.ok(memSum.length <= 2200, "ringkasan memori dibatasi ~2 KB, bukan dump (" + memSum.length + ")");
await fs.mkdir(path.join(home, "memory"), { recursive: true });
await fs.writeFile(path.join(home, "memory", "proyek.md"), "- FAKTA-MEMORI-UJI: deploy pakai systemd.\n");
const memRun = await cli(["run", "cek memori", "--no-save"]);
assert.match(memRun.stdout, /MEMORI=ada/, "ringkasan memori harus disuntik ke system prompt");
console.log("OK  memory: save/list/read jalan, dedupe + replace, guard nama ditolak, ringkasan <= 2 KB masuk system prompt");

// 8e) P1 read_image: PNG/JPEG -> image_url base64, batas ukuran, guard kredensial
const pngBytes = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("kotak-uji-png", "utf8"),
]);
await fs.writeFile(path.join(projectDir, "kotak.png"), pngBytes);
await fs.writeFile(path.join(projectDir, "catatan.txt"), "bukan gambar\n");
const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpeg-uji", "utf8")]);
await fs.writeFile(path.join(projectDir, "foto.jpg"), jpegBytes);
const imgCli = await cli(["run", "uji gambar", "--no-save"]);
assert.match(imgCli.stdout, /gambar oke/);
const imgMsg = (lastBody?.messages || []).find(
  (m) => Array.isArray(m.content) && m.content.some((p) => p?.type === "image_url")
);
assert.ok(imgMsg, "gambar harus dikirim sebagai pesan dengan image_url");
const imgPart = imgMsg.content.find((p) => p.type === "image_url");
assert.match(imgPart.image_url.url, /^data:image\/png;base64,/, "image_url harus data URI base64 PNG");
const imgText = await execTool("read_image", { path: "kotak.png" }, { ...sctx, workdir: projectDir });
assert.match(imgText, /^OK: gambar kotak\.png \(image\/png/);
assert.ok(!imgText.includes("base64,"), "base64 tidak boleh dicetak ke output teks tool");
assert.match(await execTool("read_image", { path: "foto.jpg" }, { ...sctx, workdir: projectDir }), /image\/jpeg/);
assert.match(await execTool("read_image", { path: "catatan.txt" }, { ...sctx, workdir: projectDir }), /^error: .*format gambar/);
assert.match(await execTool("read_image", { path: "kotak.png" }, { ...sctx, workdir: projectDir, vision: false }), /^error: .*nonaktif/);
assert.match(await execTool("read_image", { path: ".env" }, sctx), /^error: .*kredensial/);
const { readImageFile, MAX_IMAGE_BYTES } = await import("../src/tools.mjs");
await assert.rejects(readImageFile({ path: "kotak.png" }, projectDir, { maxBytes: 4 }), /terlalu besar/);
assert.equal(MAX_IMAGE_BYTES, 2 * 1024 * 1024);
console.log("OK  read_image: PNG/JPEG jadi image_url base64, batas 2 MB, tolak non-gambar + kredensial + vision=false");

// 8f) P1 ringkasan konteks otomatis: riwayat > N pesan diringkas jadi 1 pesan summary + tersimpan di sesi
const ringId = "20261229-120000-ring";
const ringMessages = [];
for (let i = 1; i <= 8; i += 1) {
  ringMessages.push({ role: i % 2 ? "user" : "assistant", content: `pesan lama ${i}` });
}
await fs.mkdir(path.join(home, "sessions"), { recursive: true });
await fs.writeFile(
  path.join(home, "sessions", ringId + ".json"),
  JSON.stringify({ id: ringId, workdir: projectDir, model: "mock-1", title: "sesi ringkas", createdAt: new Date().toISOString(), messages: ringMessages, todos: [] })
);
await cli(["config", "set", "summaryThreshold", "4"]);
const ringRun = await cli(["run", "uji ringkasan", "--session", ringId]);
assert.match(ringRun.stdout, /ringkasan oke/);
const ringSent = lastBody?.messages || [];
assert.equal(ringSent[0].role, "system");
assert.match(String(ringSent[1].content), /Ringkasan riwayat sesi sebelumnya/);
assert.match(String(ringSent[1].content), /RINGKASAN-UJI/);
assert.ok(!JSON.stringify(ringSent).includes("pesan lama 1"), "riwayat lama harus diganti 1 pesan summary");
const ringSess = JSON.parse(await fs.readFile(path.join(home, "sessions", ringId + ".json"), "utf8"));
assert.match(String(ringSess.summary || ""), /RINGKASAN-UJI/, "summary harus tersimpan di sesi");
assert.ok(ringSess.messages.length < 8, "pesan sesi harus terkompresi jadi summary + pesan baru");
await cli(["config", "set", "summaryThreshold", "40"]);
console.log("OK  ringkasan konteks: riwayat > N diringkas jadi 1 pesan summary dan tersimpan di sesi");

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
assert.match(unFull.stdout, /npm uninstall -g vkagent-ai/);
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
    'echo "npm error Error: EACCES: permission denied, rename /usr/lib/node_modules/vkagent-ai" >&2',
    "exit 1",
  ].join("\n") + "\n",
  { mode: 0o755 }
);
const unPerm = await cli(["uninstall", "--yes", "--purge"], { env: { ...env, PATH: fakeBin + ":" + process.env.PATH } }).then(
  (r) => ({ code: 0, out: r.stdout + r.stderr }),
  (e) => ({ code: e.code, out: String(e.stdout || "") + String(e.stderr || "") })
);
assert.equal(unPerm.code, 1, "purge gagal karena EACCES harus keluar 1");
assert.match(unPerm.out, /sudo npm uninstall -g vkagent-ai/, "pesan harus menyarankan sudo npm uninstall");
assert.match(unPerm.out, /sudo rm -rf \/usr\/lib\/node_modules\/vkagent-ai/, "pesan harus memberi path hapus manual");
console.log("OK  uninstall --purge EACCES: pesan menunjuk sudo npm uninstall + hapus manual (exit 1)");

console.log(`\nSEMUA UJI LULUS (${upstreamCalls} panggilan upstream)`);
upstream.close();
authStub.close();
await fs.rm(tmp, { recursive: true, force: true });
