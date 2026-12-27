/**
 * Test unit tampilan TUI + splash (tanpa TTY): render entri, lipat/buka, frame, key parser.
 * Jalankan: node test/tui.mjs
 */
import assert from "node:assert/strict";
import { renderEntries, renderFrame, renderStatusLines, parseKeys, labelForTool, completeSlash } from "../src/tui.mjs";
import { buildSplashFrame } from "../src/splash.mjs";
import { wrapPlain, visWidth, stripAnsi, truncate } from "../src/theme.mjs";
import { enterScreen, leaveScreen, screenActive } from "../src/termguard.mjs";

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("ok   " + name);
  } catch (err) {
    console.error("FAIL " + name + "\n     " + err.message);
    process.exitCode = 1;
  }
}

const entries = [
  { id: 1, kind: "user", text: "cek disk & memory" },
  { id: 2, kind: "thought", text: "Melihat isi direktori dulu. Pakai tool bash.", done: true },
  { id: 3, kind: "run", verb: "Ran", detail: "cd /tmp && ls -la", lines: 42, ok: true, result: "total 0\nfile a", durationMs: 1200 },
  { id: 4, kind: "error", text: "This model has no healthy route right now. (HTTP 502)", count: 3 },
  { id: 5, kind: "assistant", text: "Selesai. Isi direktori sudah dicek." },
];

check("teks user diawali prompt indigo", () => {
  const lines = renderEntries([entries[0]], 80).map(stripAnsi);
  assert.match(lines[0], /^❯ cek disk & memory/);
});

check("thought terlipat: Thought · ctrl+t to expand", () => {
  const lines = renderEntries([entries[1]], 100).map(stripAnsi);
  assert.equal(lines[0].trim(), "Thought · ctrl+t to expand");
  assert.ok(!lines.join("\n").includes("Melihat isi direktori"));
});

check("thought terbuka menampilkan isi", () => {
  const lines = renderEntries([entries[1]], 100, { expanded: new Set([2]) }).map(stripAnsi);
  assert.ok(lines.join("\n").includes("Melihat isi direktori dulu"));
});

check("baris tool: ✓ Ran <cmd> · durasi · N lines", () => {
  const lines = renderEntries([entries[2]], 120).map(stripAnsi);
  assert.match(lines[0], /^✓ Ran cd \/tmp && ls -la · 1\.2s · 42 lines/);
});

check("baris error merah dengan hitungan ×N", () => {
  const lines = renderEntries([entries[3]], 100).map(stripAnsi);
  assert.equal(lines[0].trim(), "Error: This model has no healthy route right now. (HTTP 502) ×3");
});

check("semua baris tidak melebihi lebar kolom", () => {
  for (const width of [40, 60, 90, 120]) {
    const lines = renderEntries(entries, width, { expanded: new Set([2, 3]) });
    for (const l of lines) assert.ok(visWidth(l) <= width, `lebar ${visWidth(l)} > ${width}: ${stripAnsi(l)}`);
  }
});

check("tool label per nama tool", () => {
  assert.deepEqual(labelForTool("bash", { command: "ls -la" }), { verb: "Ran", detail: "ls -la", icon: "run" });
  assert.equal(labelForTool("read_file", { path: "src/a.mjs" }).verb, "Read");
  assert.equal(labelForTool("edit_file", { path: "a" }).verb, "Edited");
  assert.equal(labelForTool("write_file", { path: "a" }).verb, "Wrote");
});

check("status bar: model · plan · thinking + baris sesi", () => {
  const [l1, l2] = renderStatusLines({
    cols: 120,
    status: { modelLabel: "DeepSeek V4.1 Flash", plan: "free", thinking: "medium", sessionId: "S1", policy: "auto", workdir: "/tmp/x", version: "1.2.0" },
  }).map(stripAnsi);
  assert.match(l1, /^│ ◉ DeepSeek V4\.1 Flash · free · thinking: medium ~/);
  assert.match(l2, /sesi S1 · izin auto · \/tmp\/x · v1\.2\.0 · ● shield/);
});

check("frame: tinggi pas & ada garis pemisah + placeholder", () => {
  const frame = renderFrame({ cols: 100, rows: 24, entries, status: { modelLabel: "m", plan: "free" } }).map(stripAnsi);
  assert.equal(frame.length, 24);
  assert.ok(frame[20].startsWith("─".repeat(50)));
  assert.ok(frame[21].includes('Try "check disk & memory" or "start a new project" · /help for commands'));
});

check("frame dengan input terisi menampilkan teks", () => {
  const frame = renderFrame({ cols: 100, rows: 24, entries: [], buffer: "halo dunia", cursor: 5 }).map(stripAnsi);
  assert.ok(frame[21].includes("halo dunia"));
});

check("key parser: panah, ctrl+t, ctrl+c, paste", () => {
  const keys = parseKeys("\x1b[A\x1b[B\x1b[5~\x1b[6~\x14\x03ab\x1b[200~halo\ndunia\x1b[201~");
  assert.deepEqual(
    keys.map((k) => k.name),
    ["up", "down", "pageup", "pagedown", "ctrl+t", "ctrl+c", "char", "char", "paste"]
  );
  assert.equal(keys[8].text, "halo\ndunia");
});

check("splash frame: logo + langkah + bar progres", () => {
  const frame = buildSplashFrame({
    cols: 90,
    rows: 26,
    tick: 3,
    version: "v1.2.0",
    steps: [
      { label: "memuat konfigurasi", done: true },
      { label: "model aktif", detail: "deepseek", done: false },
    ],
  }).map(stripAnsi);
  assert.equal(frame.length, 26);
  const text = frame.join("\n");
  assert.ok(text.includes("vkagent-cli") || text.includes("V K A G E N T - C L I"));
  assert.ok(text.includes("v1.2.0"));
  assert.ok(text.includes("✓ memuat konfigurasi"));
  assert.ok(text.includes("━"));
});

check("wrapPlain & truncate menjaga lebar", () => {
  const lines = wrapPlain("kata ".repeat(30), 40);
  for (const l of lines) assert.ok(visWidth(l) <= 40);
  assert.ok(visWidth(truncate("x".repeat(100), 20)) <= 20);
});

check("tab completion slash", () => {
  assert.equal(completeSlash("/he"), "/help");
  assert.equal(completeSlash("/m"), "/model ");
  assert.equal(completeSlash("/zz"), "");
});

check("termguard: masuk layar alternatif sekali, keluar menutup kursor + layar", () => {
  const written = [];
  const fakeOut = { write: (s) => written.push(s) };
  enterScreen(fakeOut);
  enterScreen(fakeOut); // tidak boleh dua kali
  assert.equal(written.filter((s) => s.includes("\x1b[?1049h")).length, 1);
  assert.equal(screenActive(), true);
  leaveScreen(fakeOut);
  const leave = written.filter((s) => s.includes("\x1b[?1049l"));
  assert.equal(leave.length, 1);
  assert.ok(leave[0].includes("\x1b[?25h"), "kursor harus ditampilkan lagi");
  assert.equal(screenActive(), false);
  leaveScreen(fakeOut); // idempoten
  assert.equal(written.filter((s) => s.includes("\x1b[?1049l")).length, 1);
});

if (!process.exitCode) console.log(`\n${passed} test TUI lulus`);
