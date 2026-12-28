/**
 * Test unit tampilan TUI + splash (tanpa TTY): render entri, lipat/buka, frame, key parser.
 * Jalankan: node test/tui.mjs
 */
import assert from "node:assert/strict";
import { renderEntries, renderFrame, renderStatusLines, parseKeys, labelForTool, completeSlash, slashMenuItems, renderSlashMenu, SLASH_COMMANDS, Tui } from "../src/tui.mjs";
import { buildSplashFrame } from "../src/splash.mjs";
import { buildLoginFrame, loginScreenEnabled } from "../src/loginscreen.mjs";
import { wrapPlain, visWidth, stripAnsi, truncate } from "../src/theme.mjs";
import { enterScreen, leaveScreen, screenActive, setScreenMode } from "../src/termguard.mjs";
import { createScreen, screenMode } from "../src/screen.mjs";
import { resumeHintLine, emptySessionLine, saveFailedLine, persistSession } from "../src/repl.mjs";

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

check("termguard (mode alt): masuk layar alternatif sekali, keluar menutup kursor + layar", () => {
  const written = [];
  const fakeOut = { write: (s) => written.push(s) };
  setScreenMode("alt");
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
  setScreenMode("inline");
});

check("termguard (mode inline): tidak pernah menulis alternate screen", () => {
  const written = [];
  const fakeOut = { write: (s) => written.push(s) };
  setScreenMode("inline");
  enterScreen(fakeOut);
  leaveScreen(fakeOut);
  const all = written.join("");
  assert.ok(!all.includes("\x1b[?1049h"), "tidak boleh masuk alternate screen");
  assert.ok(!all.includes("\x1b[?1049l"));
  assert.ok(all.includes("\x1b[?25h"), "kursor tetap dikembalikan");
});

check("mode layar bawaan = inline (tanpa alternate screen)", () => {
  assert.equal(screenMode({ flags: {}, env: {} }), "inline");
  assert.equal(screenMode({ flags: { "alt-screen": true }, env: {} }), "alt");
  assert.equal(screenMode({ flags: {}, env: { VKAGENT_CLI_ALT_SCREEN: "1" } }), "alt");
});

check("layar inline: gambar pertama tanpa escape alt, gambar ulang naik ke atas blok", () => {
  const written = [];
  const fakeOut = { write: (s) => written.push(s) };
  const screen = createScreen(fakeOut, "inline");
  screen.start();
  screen.draw(["baris 1", "baris 2", "baris 3"]);
  screen.draw(["baris 1b", "baris 2b", "baris 3b"]);
  const all = written.join("");
  assert.ok(!all.includes("\x1b[?1049h"), "layar utama tidak boleh pindah ke alternate screen");
  // gambar ulang: naik (3-1)=2 baris lalu hapus tiap baris
  assert.ok(all.includes("\x1b[2A"), "harus naik 2 baris sebelum menggambar ulang");
  assert.equal((all.match(/\x1b\[2K/g) || []).length, 6, "tiap baris dibersihkan dulu (2 frame x 3 baris)");
  assert.equal(screen.drawnLines, 3);
});

check("layar inline: clear menghapus blok dan mengembalikan kursor ke atas", () => {
  const written = [];
  const fakeOut = { write: (s) => written.push(s) };
  const screen = createScreen(fakeOut, "inline");
  screen.start();
  screen.draw(["a", "b"]);
  written.length = 0;
  screen.clear();
  const out = written.join("");
  assert.ok(out.includes("\x1b[1A"), "naik 1 baris");
  assert.equal((out.match(/\x1b\[2K/g) || []).length, 2);
  assert.equal(screen.drawnLines, 0);
});

check("layar inline: stop() menghapus hanya blok TUI, layar & riwayat terminal tetap utuh", () => {
  const written = [];
  const fakeOut = { write: (s) => written.push(s) };
  const screen = createScreen(fakeOut, "inline", { clearOnExit: true });
  screen.start();
  screen.draw(["transcript vkagent", "baris dua"]);
  written.length = 0;
  screen.stop();
  const out = written.join("");
  assert.ok(!out.includes("\x1b[2J"), "tidak menghapus seluruh layar (riwayat terminal tetap terlihat)");
  assert.ok(!out.includes("\x1b[3J"), "scrollback tidak dihapus");
  assert.ok(!out.includes("\x1b[?1049h"), "tetap tanpa alternate screen");
  assert.equal((out.match(/\x1b\[2K/g) || []).length, 2, "2 baris blok TUI dihapus di tempat");
  assert.ok(out.includes("\x1b[1A"), "kursor naik ke baris atas blok");
  assert.ok(out.includes("\x1b[?25h"), "kursor ditampilkan lagi");
});

check("petunjuk lanjut sesi menyebut perintah --session <id> continue", () => {
  const line = resumeHintLine("20261228-1027");
  assert.match(line, /melanjutkan sesi ini/i);
  assert.ok(line.includes("vkagent-cli --session 20261228-1027 continue"));
});

check("sesi kosong tidak diumumkan 'tersimpan' dan tidak ditulis", async () => {
  let writes = 0;
  const res = await persistSession({ id: "20261228-114803-r8ym", messages: [] }, async () => {
    writes += 1;
  });
  assert.equal(res.saved, false);
  assert.equal(res.reason, "empty");
  assert.equal(writes, 0, "berkas sesi tidak ditulis");
  assert.match(emptySessionLine("20261228-114803-r8ym"), /tidak disimpan/i);
  assert.ok(!/tersimpan\./.test(emptySessionLine("x")), "tidak mengaku tersimpan");
});

check("gagal tulis sesi dilaporkan, bukan ditelan", async () => {
  const boom = new Error("EACCES: permission denied");
  const res = await persistSession({ id: "s1", messages: [{ role: "user", content: "hai" }] }, async () => {
    throw boom;
  });
  assert.equal(res.saved, false);
  assert.equal(res.reason, "error");
  assert.equal(res.error, boom);
  assert.match(saveFailedLine("s1", boom), /GAGAL menyimpan sesi s1: EACCES/);
});

check("sesi berisi pesan benar-benar ditulis lalu dilaporkan tersimpan", async () => {
  const written = [];
  const res = await persistSession({ id: "s2", messages: [{ role: "user", content: "hai" }] }, async (s) => {
    written.push(s);
  });
  assert.equal(res.saved, true);
  assert.equal(written.length, 1);
  assert.equal(written[0].id, "s2");
});

check("layar inline: --keep-screen mempertahankan transcript setelah keluar", () => {
  const written = [];
  const fakeOut = { write: (s) => written.push(s) };
  const screen = createScreen(fakeOut, "inline", { clearOnExit: false });
  screen.start();
  screen.draw(["transcript vkagent"]);
  written.length = 0;
  screen.stop();
  const out = written.join("");
  assert.ok(!out.includes("\x1b[2J"), "transcript tidak dihapus");
  assert.ok(out.includes("\x1b[?25h"), "kursor dikembalikan");
});

check("klik mouse & focus event tidak mengetik ke kotak input", () => {
  const keys = parseKeys("\x1b[<0;12;5M\x1b[<0;12;5m\x1b[I\x1b[Oab");
  assert.deepEqual(
    keys.map((k) => k.name),
    ["ignore", "ignore", "ignore", "ignore", "char", "char"]
  );
  assert.ok(!keys.some((k) => k.name === "char" && /[<;M]/.test(k.text)), "tidak ada sisa urutan mouse masuk buffer");
  assert.equal(keys.filter((k) => k.name === "ignore").length, 4);
});

check("menu slash muncul begitu ketik / dan menyaring sesuai awalan", () => {
  const all = slashMenuItems("/");
  assert.ok(all.length >= 5, "semua perintah tampil saat buffer hanya '/': " + all.length);
  assert.ok(all.some((c) => c.cmd === "/help") && all.some((c) => c.cmd === "/model"));
  assert.deepEqual(slashMenuItems("/m").map((c) => c.cmd), ["/model"]);
  assert.deepEqual(slashMenuItems("/he").map((c) => c.cmd), ["/help"]);
  assert.equal(slashMenuItems("/model ").length, 0, "sudah ada spasi -> menu tutup");
  assert.equal(slashMenuItems("halo").length, 0);
});

check("baris menu slash: seleksi ditandai, ada deskripsi, lebar aman", () => {
  const items = slashMenuItems("/");
  for (const cols of [40, 80, 120]) {
    const lines = renderSlashMenu({ cols, items, selected: 1 });
    assert.equal(lines.length, items.length);
    for (const l of lines) assert.ok(visWidth(l) <= cols, `lebar ${visWidth(l)} > ${cols}`);
  }
  const plain = renderSlashMenu({ cols: 100, items, selected: 0 }).map(stripAnsi);
  assert.match(plain[0], /▸ \/help\s+tampilkan bantuan/);
  assert.match(plain[1], /\/model\s+lihat \/ ganti model/);
});

check("frame dengan menu tetap setinggi layar dan menu duduk di atas kotak input", () => {
  const items = slashMenuItems("/");
  const frame = renderFrame({ cols: 100, rows: 24, entries, buffer: "/", menu: { items, selected: 0 } }).map(stripAnsi);
  assert.equal(frame.length, 24);
  assert.ok(frame[24 - 3 - items.length].includes("▸ /help"), "baris pertama menu");
  assert.ok(frame[24 - 4 - items.length].startsWith("─"), "garis pemisah tepat di atas menu");
  assert.ok(frame[21].includes("▌ /"), "kotak input di bawah menu");
});

check("Tui: panah pindah pilihan, Tab mengisi kotak input, Enter menjalankan", () => {
  const tui = new Tui({ cfg: { workdir: "/tmp", model: "m" }, status: {} });
  tui.draw = () => {};
  tui.buffer = "/";
  tui.cursor = 1;
  const items = tui.slashItems();
  assert.equal(items.length, slashMenuItems("/").length);
  tui.handleKey({ name: "down" });
  assert.equal(tui.menuSelected(tui.slashItems()), 1);
  tui.handleKey({ name: "up" });
  assert.equal(tui.menuSelected(tui.slashItems()), 0);
  tui.handleKey({ name: "tab" });
  assert.equal(tui.buffer, "/help");
  assert.equal(tui.cursor, 5);
  assert.equal(tui.slashItems().length, 0, "menu tertutup setelah dipilih");
  // Enter pada perintah yang sudah persis mengirim baris ke REPL
  let sent = null;
  tui.pendingResolve = (v) => (sent = v);
  tui.buffer = "/model 2";
  tui.cursor = 8;
  tui.handleKey({ name: "enter" });
  assert.equal(sent, "/model 2");
});

check("Tui: Escape menutup menu tanpa menghapus ketikan", () => {
  const tui = new Tui({ cfg: { workdir: "/tmp", model: "m" }, status: {} });
  tui.draw = () => {};
  tui.buffer = "/m";
  tui.cursor = 2;
  assert.equal(tui.slashItems().length, 1);
  tui.handleKey({ name: "escape" });
  assert.equal(tui.slashItems().length, 0);
  assert.equal(tui.buffer, "/m");
  tui.handleKey({ name: "char", text: "o" });
  assert.equal(tui.buffer, "/mo");
  assert.equal(tui.slashItems().length, 1, "navigasi/ketikan baru memunculkan menu lagi");
});

check("layar login: kotak memuat URL + kode perangkat + status menunggu", () => {
  const frame = buildLoginFrame({
    cols: 100,
    rows: 30,
    verificationUrl: "https://vkagent-ai.vieni.my.id/device?code=VK-7QK2-9XPD",
    userCode: "VK-7QK2-9XPD",
    expiresIn: 600,
    elapsedSec: 12,
    status: "waiting",
    tick: 3,
  });
  assert.equal(frame.length, 30);
  const plain = frame.map(stripAnsi).join("\n");
  assert.ok(plain.includes("https://vkagent-ai.vieni.my.id/device?code=VK-7QK2-9XPD"), "URL login tampil utuh");
  assert.ok(plain.includes("VK-7QK2-9XPD"), "kode perangkat tampil");
  assert.ok(plain.includes("menunggu login di browser..."), "status menunggu tampil");
  assert.ok(plain.includes("sisa 9:48"), "sisa waktu kode dihitung");
  assert.ok(plain.includes("Ctrl+C untuk batal"), "petunjuk batal tampil");
  assert.ok(plain.includes("╭") && plain.includes("╰"), "kotak rapi dengan sudut bulat");
  for (const line of frame) assert.equal(visWidth(line), 100, "semua baris selebar kolom");
});

check("layar login: status akhir approved/denied dan lebar sempit tetap aman", () => {
  const approved = buildLoginFrame({ cols: 44, rows: 16, verificationUrl: "https://situs.contoh/device?code=ABCD", userCode: "ABCD", status: "approved" })
    .map(stripAnsi)
    .join("\n");
  assert.ok(approved.includes("login disetujui"), "status approved terlihat");
  const denied = buildLoginFrame({ cols: 80, rows: 20, verificationUrl: "u", userCode: "k", status: "denied" })
    .map(stripAnsi)
    .join("\n");
  assert.ok(denied.includes("login ditolak di browser"), "status denied terlihat");
  for (const line of buildLoginFrame({ cols: 40, rows: 12, verificationUrl: "https://contoh.id/device", userCode: "ABCD" })) {
    assert.equal(visWidth(line), 40, "lebar 40 tetap presisi");
  }
});

check("layar login hanya aktif di TTY yang mendukung warna", () => {
  assert.equal(loginScreenEnabled({ flags: {}, tty: false }), false);
  assert.equal(loginScreenEnabled({ flags: { "no-login-screen": true }, tty: true }), false);
  const prev = process.env.VKAGENT_CLI_PLAIN;
  process.env.VKAGENT_CLI_PLAIN = "1";
  assert.equal(loginScreenEnabled({ flags: {}, tty: true }), false);
  if (prev === undefined) delete process.env.VKAGENT_CLI_PLAIN;
  else process.env.VKAGENT_CLI_PLAIN = prev;
});

check("semua perintah di menu benar-benar dikenali REPL", () => {
  const cmds = SLASH_COMMANDS.map((c) => c.cmd);
  for (const c of ["/help", "/model", "/cwd", "/session", "/clear", "/exit", "/quit"]) {
    assert.ok(cmds.includes(c), "menu kurang " + c);
  }
  assert.ok(!cmds.includes("/compact"), "perintah yang belum ada tidak ditampilkan di menu");
});

if (!process.exitCode) console.log(`\n${passed} test TUI lulus`);
