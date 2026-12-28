/**
 * TUI layar penuh vkagent-ai — tampilan terminal ala capture: transcript yang bisa
 * dilipat (Thought · ctrl+t to expand / ✓ Ran ... · N lines), garis pemisah, kotak input,
 * dan status bar model + sesi di baris paling bawah.
 */
import { C, colorEnabled, paint, truncate, visWidth, wrapPlain } from "./theme.mjs";
import { installTermGuard } from "./termguard.mjs";
import { clearOnExit, createScreen, screenMode } from "./screen.mjs";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const PLACEHOLDER = 'Try "check disk & memory" or "start a new project" · /help for commands';

let nextId = 1;
export function entryId() {
  nextId += 1;
  return nextId;
}

// ---------- pembentukan entri ----------

export function makeEntry(kind, data = {}) {
  return { id: data.id || entryId(), kind, collapsed: true, ...data };
}

export function labelForTool(name, args = {}) {
  const a = args || {};
  const first = (v) => String(v ?? "").split(/\r?\n/)[0];
  switch (name) {
    case "bash":
      return { verb: "Ran", detail: first(a.command || a.cmd || ""), icon: "run" };
    case "read_file":
      return { verb: "Read", detail: first(a.path || a.file || ""), icon: "run" };
    case "write_file":
      return { verb: "Wrote", detail: first(a.path || a.file || ""), icon: "run" };
    case "edit_file":
      return { verb: "Edited", detail: first(a.path || a.file || ""), icon: "run" };
    case "grep":
      return { verb: "Searched", detail: first(a.pattern || a.query || ""), icon: "run" };
    case "list_dir":
      return { verb: "Listed", detail: first(a.path || a.dir || "."), icon: "run" };
    case "glob":
      return { verb: "Globbed", detail: first(a.pattern || ""), icon: "run" };
    case "todo":
      return { verb: "Todo", detail: first([a.action || "list", a.text || a.id || ""].join(" ")), icon: "run" };
    case "web_fetch":
      return { verb: "Fetched", detail: first(a.url || ""), icon: "run" };
    case "web_search":
      return { verb: "Searched web", detail: first(a.query || ""), icon: "run" };
    case "skill":
      return { verb: "Skill", detail: first([a.action || "list", a.name || ""].join(" ")), icon: "run" };
    case "memory_save":
      return { verb: "Memory saved", detail: first(a.name || a.content || ""), icon: "run" };
    case "memory_list":
      return { verb: "Memory list", detail: "", icon: "run" };
    case "memory_read":
      return { verb: "Memory read", detail: first(a.name || ""), icon: "run" };
    case "read_image":
      return { verb: "Read image", detail: first(a.path || ""), icon: "run" };
    default:
      return { verb: String(name || "tool"), detail: first(JSON.stringify(a ?? {})), icon: "run" };
  }
}

// ---------- render entri -> baris ----------

function indentWrap(text, width, prefix, paintFn) {
  const pad = " ".repeat(visWidth(prefix));
  const lines = wrapPlain(text, Math.max(10, width - visWidth(prefix)));
  return lines.map((l, i) => (i === 0 ? prefix : pad) + paintFn(l));
}

/**
 * Ubah daftar entri menjadi baris-baris siap gambar (sudah berwarna, <= width).
 */
export function renderEntries(entries, width, { expanded = new Set(), tick = 0 } = {}) {
  const lines = [];
  const w = Math.max(20, width);
  for (const e of entries) {
    switch (e.kind) {
      case "user": {
        for (const l of indentWrap(e.text, w, paint("❯ ", C.accent, { bold: true }), (s) => paint(s, C.user, { bold: true }))) lines.push(l);
        lines.push("");
        break;
      }
      case "assistant": {
        for (const l of wrapPlain(e.text, w)) lines.push(l === "" ? "" : paint(l, C.bright));
        lines.push("");
        break;
      }
      case "thought": {
        const open = expanded.has(e.id);
        const spinner = SPINNER[tick % SPINNER.length];
        const head = e.done
          ? `${paint("Thought", C.dim)} ${paint("· ctrl+t to expand", C.faint)}`
          : `${paint(`${spinner} Thinking`, C.accentSoft)} ${paint("· ctrl+t to expand", C.faint)}`;
        lines.push(head);
        if (open || !e.done) {
          const body = String(e.text || "").trim();
          if (body) {
            for (const l of indentWrap(body, w, paint("  │ ", C.faint), (s) => paint(s, C.dim, { italic: true }))) lines.push(l);
          }
        }
        lines.push("");
        break;
      }
      case "run": {
        const open = expanded.has(e.id);
        const ok = e.ok !== false;
        const mark = ok ? paint("✓", C.ok, { bold: true }) : paint("✗", C.err, { bold: true });
        const verb = paint(e.verb || "Ran", ok ? C.dim : C.err);
        const detail = paint(String(e.detail || ""), ok ? C.text : C.err);
        const meta = [];
        if (e.durationMs >= 500) meta.push(`${(e.durationMs / 1000).toFixed(1)}s`);
        if (Number.isFinite(e.lines)) meta.push(`${e.lines} lines`);
        if (e.running) meta.push(`${SPINNER[tick % SPINNER.length]}`);
        const suffix = meta.length ? paint(" · " + meta.join(" · "), C.faint) : "";
        lines.push(truncate(`${mark} ${verb} ${detail}${suffix}`, w));
        if (open) {
          const body = String(e.result || "").trim() || "(kosong)";
          for (const l of indentWrap(body, w, paint("  │ ", C.faint), (s) => paint(s, C.dim))) lines.push(l);
        }
        lines.push("");
        break;
      }
      case "error": {
        const count = (e.count || 1) > 1 ? ` ${paint(`×${e.count}`, C.dim)}` : "";
        const head = `${paint("Error:", C.err, { bold: true })} ${paint(String(e.text || ""), C.err)}${count}`;
        lines.push(truncate(head, w));
        lines.push("");
        break;
      }
      case "info":
      case "meta": {
        for (const l of wrapPlain(String(e.text || ""), w)) lines.push(l === "" ? "" : paint(l, C.dim, e.kind === "meta" ? { italic: true } : {}));
        lines.push("");
        break;
      }
      default: {
        for (const l of wrapPlain(String(e.text || ""), w)) lines.push(paint(l, C.text));
        lines.push("");
      }
    }
  }
  return lines;
}

export function collapsibleEntries(entries) {
  return entries.filter((e) => e.kind === "thought" || e.kind === "run");
}

// ---------- menu slash command ----------

export const SLASH_COMMANDS = [
  { cmd: "/help", desc: "tampilkan bantuan & daftar tombol" },
  { cmd: "/model", desc: "lihat / ganti model (daftar aktif ikut web) · /model refresh paksa ambil ulang", arg: true },
  { cmd: "/cwd", desc: "lihat / ganti direktori kerja sesi", arg: true },
  { cmd: "/session", desc: "info sesi yang sedang berjalan" },
  { cmd: "/clear", desc: "reset riwayat percakapan (sesi baru)" },
  { cmd: "/exit", desc: "keluar dari CLI" },
  { cmd: "/quit", desc: "keluar dari CLI" },
];

/** Daftar slash command yang cocok dengan awal buffer (menu muncul selama belum ada spasi). */
export function slashMenuItems(buffer) {
  const text = String(buffer || "").toLowerCase();
  if (!text.startsWith("/") || text.includes(" ")) return [];
  const hits = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(text));
  // dulu "" -> semua perintah muncul, termasuk saat baru ketik "/"
  return hits;
}

/** Baris-baris menu slash untuk digambar di atas kotak input. */
export function renderSlashMenu({ cols, items = [], selected = 0, maxRows = 8 }) {
  const width = Math.max(20, cols);
  const shown = items.slice(0, Math.max(1, maxRows));
  return shown.map((it, i) => {
    const on = i === selected;
    const bullet = on ? paint("▸", C.accent, { bold: true }) : paint("▸", C.faint);
    const cmd = paint(it.cmd.padEnd(16), on ? C.accent : C.bright, { bold: on });
    const desc = paint(truncate(it.desc, Math.max(8, width - 22)), on ? C.text : C.dim);
    return truncate(`${paint("│", C.accent)} ${bullet} ${cmd} ${desc}`, width);
  });
}

// ---------- kotak input & status ----------

export function renderInputLine({ cols, buffer = "", cursor = 0, focused = true, busy = false, approval = null, tick = 0 }) {
  const inner = Math.max(10, cols - 4); // border + prompt
  if (approval) {
    const q = truncate(`${approval.question} [y/N]`, inner);
    return `${paint("│", C.accent)} ${paint(q, C.warn, { bold: true })}`;
  }
  const promptGlyph = busy ? SPINNER[tick % SPINNER.length] : "▌";
  const prompt = paint(`${promptGlyph} `, busy ? C.accentSoft : C.accent, { bold: true });
  if (!buffer) {
    return `${paint("│", C.accent)} ${prompt}${paint(truncate(PLACEHOLDER, inner), C.faint)}`;
  }
  // jendela teks kalau lebih panjang dari kolom
  let view = buffer;
  let cur = cursor;
  if (cur > inner) {
    const cut = cur - inner;
    view = buffer.slice(cut);
    cur -= cut;
  }
  if (view.length < inner) view = view.slice(0, inner);
  const before = view.slice(0, cur);
  const at = view.slice(cur, cur + 1) || " ";
  const after = view.slice(cur + 1);
  const withCursor = focused && colorEnabled ? `\x1b[48;2;248;250;252m\x1b[38;2;15;23;42m${at}\x1b[0m` : at;
  return `${paint("│", C.accent)} ${prompt}${paint(before, C.bright)}${withCursor}${paint(after, C.bright)}`;
}

export function renderStatusLines({ cols, status = {}, tick = 0, busy = false }) {
  const spin = busy ? SPINNER[tick % SPINNER.length] + " " : "";
  const modelLabel = status.modelLabel || status.model || "(model belum dipilih)";
  const plan = status.plan || "free";
  const thinking = status.thinking || "medium";
  const dot = paint("◉", C.accent, { bold: true });
  const line1 = `${paint("│", C.accent)} ${dot} ${paint(spin + modelLabel, C.bright, { bold: true })} ${paint(`· ${plan} · thinking: ${thinking} ~`, C.dim)}`;

  const bits = [];
  if (status.sessionId) bits.push(`sesi ${status.sessionId}`);
  bits.push(`izin ${status.policy || "auto"}`);
  bits.push(status.workdir || "");
  if (status.age) bits.push(status.age);
  bits.push(status.version ? `v${status.version}` : "");
  const line2body = bits.filter(Boolean).join(" · ");
  const shield = status.shield === false ? "" : ` · ${paint("●", C.accent)} ${paint("shield", C.dim)}`;
  const line2 = `${paint("│", C.accent)} ${paint(truncate(line2body, Math.max(10, cols - 14)), C.dim)}${shield}`;
  return [truncate(line1, cols), truncate(line2, cols)];
}

export function renderFrame({ cols, rows, entries = [], expanded = new Set(), buffer = "", cursor = 0, focused = true, busy = false, approval = null, status = {}, scroll = 0, tick = 0, menu = null }) {
  const width = Math.max(40, cols);
  const height = Math.max(10, rows);
  const menuLines = menu && menu.items && menu.items.length ? renderSlashMenu({ cols: width, items: menu.items, selected: menu.selected || 0, maxRows: Math.max(2, Math.floor(height / 3)) }) : [];
  const bodyHeight = Math.max(3, height - 4 - menuLines.length);
  const all = renderEntries(entries, width, { expanded, tick });
  const maxScroll = Math.max(0, all.length - bodyHeight);
  const scrolled = Math.min(Math.max(0, scroll), maxScroll);
  const start = maxScroll - scrolled;
  const visible = all.slice(start, start + bodyHeight).map((l) => truncate(l, width));
  while (visible.length < bodyHeight) visible.push("");

  const divider = paint("─".repeat(width), C.accent);
  const inputLine = renderInputLine({ cols: width, buffer, cursor, focused, busy, approval, tick });
  const [s1, s2] = renderStatusLines({ cols: width, status, tick, busy });
  return [...visible, divider, ...menuLines, inputLine, s1, s2];
}

// ---------- mesin input keyboard ----------

export function parseKeys(chunk) {
  const s = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk ?? "");
  const keys = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    if (rest.startsWith("\x1b[200~")) {
      const end = s.indexOf("\x1b[201~", i);
      const body = end === -1 ? s.slice(i + 6) : s.slice(i + 6, end);
      keys.push({ name: "paste", text: body.replace(/\r\n?/g, "\n") });
      i = end === -1 ? s.length : end + 6;
      continue;
    }
    // Urutan mouse (SGR `<...M/m` dan X10 `ESC [ M`) serta focus in/out (`ESC [ I` / `ESC [ O`)
    // datang setiap kali terminal diklik. Harus dibuang, bukan diketik ke kotak input.
    if (rest.startsWith("\x1b[<") || rest.startsWith("\x1b[?")) {
      const mouse = /^\x1b\[[<?][0-9;]*[A-Za-z]/.exec(rest);
      keys.push({ name: "ignore" });
      i += mouse ? mouse[0].length : 3;
      continue;
    }
    if (rest.startsWith("\x1b[M")) {
      keys.push({ name: "ignore" });
      i += 6;
      continue;
    }
    const csi = /^\x1b\[([0-9;]*)([~A-Za-z])/.exec(rest);
    if (csi) {
      if (csi[2] === "I" || csi[2] === "O") {
        keys.push({ name: "ignore" });
        i += csi[0].length;
        continue;
      }
      const [, code, final] = csi;
      const map = {
        A: "up",
        B: "down",
        C: "right",
        D: "left",
        H: "home",
        F: "end",
        "~": { "1": "home", "3": "delete", "4": "end", "5": "pageup", "6": "pagedown", "7": "home", "8": "end" }[code] || "unknown",
      };
      keys.push({ name: map[final] || "unknown" });
      i += csi[0].length;
      continue;
    }
    if (rest.startsWith("\x1bO")) {
      const final = rest[2];
      keys.push({ name: { H: "home", F: "end", A: "up", B: "down", C: "right", D: "left" }[final] || "unknown" });
      i += 3;
      continue;
    }
    const ch = rest[0];
    if (ch === "\x1b") {
      keys.push({ name: "escape" });
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      keys.push({ name: "enter" });
      i += 1;
      continue;
    }
    if (ch === "\t") {
      keys.push({ name: "tab" });
      i += 1;
      continue;
    }
    if (ch === "\x7f" || ch === "\b") {
      keys.push({ name: "backspace" });
      i += 1;
      continue;
    }
    if (ch === "\x03") {
      keys.push({ name: "ctrl+c" });
      i += 1;
      continue;
    }
    if (ch === "\x04") {
      keys.push({ name: "ctrl+d" });
      i += 1;
      continue;
    }
    if (ch === "\x14") {
      keys.push({ name: "ctrl+t" });
      i += 1;
      continue;
    }
    if (ch < " ") {
      const map = { "\x01": "ctrl+a", "\x05": "ctrl+e", "\x0b": "ctrl+k", "\x15": "ctrl+u", "\x17": "ctrl+w", "\x0c": "ctrl+l", "\x1a": "ctrl+z" };
      keys.push({ name: map[ch] || "ctrl" });
      i += 1;
      continue;
    }
    keys.push({ name: "char", text: ch });
    i += 1;
  }
  return keys;
}

// ---------- kelas TUI ----------

export class Tui {
  constructor({ cfg, version = "", status = {}, history = [] }) {
    this.cfg = cfg;
    this.version = version;
    this.entries = [];
    this.expanded = new Set();
    this.buffer = "";
    this.cursor = 0;
    this.history = history;
    this.historyIndex = -1;
    this.scroll = 0;
    this.tick = 0;
    this.menuIndex = 0;
    this.menuDismissed = false;
    this.menuNavigated = false;
    this.busy = false;
    this.busyLabel = "";
    this.approval = null;
    this.pendingResolve = null;
    this.status = { ...status, workdir: cfg.workdir, model: cfg.model, version };
    this.mounted = false;
    this.closed = false;
    this.timers = [];
    this.onKeyExtra = null;
    this._onData = (chunk) => this.handleData(chunk);
    this._onResize = () => {
      // Setelah resize posisi blok tidak bisa dihitung lagi: bersihkan lalu gambar ulang.
      this.screen.reset();
      this.draw();
    };
    this.disposeGuard = null;
    this.screen = createScreen(process.stdout, screenMode(), { clearOnExit: clearOnExit() });
  }

  get altScreen() {
    return this.screen.mode === "alt";
  }

  mount() {
    if (this.mounted) return;
    this.mounted = true;
    this.screen.start();
    this.disposeGuard = installTermGuard(process.stdout);
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    process.stdin.resume();
    this._dataListener = this._onData;
    process.stdin.on("data", this._dataListener);
    process.stdout.on("resize", this._onResize);
    this.spin = setInterval(() => {
      const busyish = this.busy || this.entries.some((e) => e.running || (e.kind === "thought" && !e.done));
      if (!busyish && !this.scroll) return;
      if (!busyish) return;
      this.tick += 1;
      this.draw();
    }, 90);
    this.draw();
  }

  unmount() {
    if (!this.mounted) return;
    this.mounted = false;
    for (const t of this.timers) clearTimeout(t);
    clearInterval(this.spin);
    process.stdin.removeListener("data", this._dataListener);
    process.stdout.removeListener("resize", this._onResize);
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.pause();
    this.screen.stop();
    if (this.disposeGuard) {
      this.disposeGuard();
      this.disposeGuard = null;
    }
    this.closed = true;
  }

  cols() {
    return process.stdout.columns || 80;
  }
  rows() {
    return process.stdout.rows || 24;
  }

  slashItems() {
    if (this.busy || this.approval || this.menuDismissed) return [];
    return slashMenuItems(this.buffer);
  }

  resetMenuOnEdit() {
    this.menuDismissed = false;
    this.menuIndex = 0;
    this.menuNavigated = false;
  }

  menuSelected(items) {
    if (!items.length) return 0;
    const idx = Math.min(Math.max(0, this.menuIndex), items.length - 1);
    return idx;
  }

  /** Terapkan pilihan menu ke kotak input (belum mengirim). */
  applySlash(item) {
    if (!item) return;
    const next = item.cmd + (item.arg ? " " : "");
    this.buffer = next;
    this.cursor = next.length;
    this.menuIndex = 0;
    this.menuNavigated = false;
    this.menuDismissed = true;
  }

  draw() {
    if (!this.mounted || this.closed) return;
    const items = this.slashItems();
    const frame = renderFrame({
      cols: this.cols(),
      rows: this.rows(),
      entries: this.entries,
      expanded: this.expanded,
      buffer: this.buffer,
      cursor: this.cursor,
      focused: !this.busy && !this.approval,
      busy: this.busy,
      approval: this.approval,
      status: this.status,
      scroll: this.scroll,
      tick: this.tick,
      menu: items.length ? { items, selected: this.menuSelected(items) } : null,
    });
    this.screen.draw(frame);
  }

  // ----- entri -----
  add(entry) {
    const e = makeEntry(entry.kind, entry);
    this.entries.push(e);
    if (e.kind === "thought" || e.kind === "run") this.expandCursor = undefined;
    if (this.scroll > 0) this.scroll += 4; // pertahankan posisi baca saat user sedang scroll
    this.draw();
    return e;
  }

  say(text, kind = "info") {
    return this.add({ kind, text });
  }

  setStatus(patch) {
    Object.assign(this.status, patch);
    this.status.workdir = this.cfg.workdir;
    this.status.model = this.cfg.model;
    this.draw();
  }

  setBusy(on, label = "") {
    this.busy = Boolean(on);
    this.busyLabel = label;
    this.draw();
  }

  /**
   * Ctrl+T: buka/lipat blok Thought & hasil tool, berurutan dari yang terbaru ke atas.
   * Tekanan pertama membuka entri terakhir, berikutnya pindah ke entri sebelumnya.
   */
  toggleExpandLast() {
    const items = collapsibleEntries(this.entries);
    if (!items.length) return;
    if (!Number.isInteger(this.expandCursor)) {
      // tekanan pertama menuju blok Thought terakhir; berikutnya berputar ke semua blok
      let start = items.length - 1;
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (items[i].kind === "thought") {
          start = i;
          break;
        }
      }
      this.expandCursor = start;
    }
    if (this.expandCursor >= items.length) this.expandCursor = items.length - 1;
    const target = items[this.expandCursor];
    if (this.expanded.has(target.id)) {
      this.expanded.delete(target.id);
      target.collapsed = true;
    } else {
      this.expanded.add(target.id);
      target.collapsed = false;
    }
    this.expandCursor = this.expandCursor > 0 ? this.expandCursor - 1 : items.length - 1;
    this.draw();
  }

  scrollBy(delta) {
    this.scroll = Math.max(0, this.scroll + delta);
    this.draw();
  }

  // ----- input -----
  /** Tunggu satu baris dari user. */
  prompt() {
    return new Promise((resolve) => {
      this.pendingResolve = resolve;
      this.buffer = "";
      this.cursor = 0;
      this.historyIndex = -1;
      this.menuIndex = 0;
      this.menuDismissed = false;
      this.menuNavigated = false;
      this.draw();
    });
  }

  /** Minta izin tool di dalam TUI (mode policy: ask). */
  askApproval(question) {
    return new Promise((resolve) => {
      this.approval = { question, resolve };
      this.draw();
    });
  }

  handleData(chunk) {
    try {
      for (const key of parseKeys(chunk)) this.handleKey(key);
    } catch (err) {
      // Satu ketikan bermasalah tidak boleh mematikan sesi dan meninggalkan layar hitam.
      this.add({ kind: "error", text: `input tidak diproses: ${err.message}` });
    }
  }

  handleKey(key) {
    if (this.approval) {
      const isYes = key.name === "char" && /^y$/i.test(key.text);
      if (["char", "enter", "escape", "ctrl+c"].includes(key.name)) {
        const { resolve, question } = this.approval;
        this.approval = null;
        this.add({ kind: "info", text: `${isYes ? "✓ diizinkan" : "✗ ditolak"}: ${question.slice(0, 100)}` });
        resolve(isYes);
        this.draw();
      }
      return;
    }

    const menu = this.slashItems();
    if (menu.length) {
      if (key.name === "up") {
        this.menuIndex = (this.menuSelected(menu) - 1 + menu.length) % menu.length;
        this.menuNavigated = true;
        this.draw();
        return;
      }
      if (key.name === "down") {
        this.menuIndex = (this.menuSelected(menu) + 1) % menu.length;
        this.menuNavigated = true;
        this.draw();
        return;
      }
      if (key.name === "tab") {
        this.applySlash(menu[this.menuSelected(menu)]);
        this.draw();
        return;
      }
      if (key.name === "escape" && !this.scroll) {
        this.menuDismissed = true;
        this.draw();
        return;
      }
      if (key.name === "enter" && !this.busy) {
        const chosen = menu[this.menuSelected(menu)];
        // Enter saat perintah belum lengkap = pilih dari menu; kalau sudah persis, jalankan.
        if (chosen && this.buffer.trim() !== chosen.cmd) {
          this.applySlash(chosen);
          this.draw();
          return;
        }
      }
    }

    switch (key.name) {
      case "char":
        this.buffer = this.buffer.slice(0, this.cursor) + key.text + this.buffer.slice(this.cursor);
        this.cursor += key.text.length;
        this.resetMenuOnEdit();
        break;
      case "paste":
        this.buffer = this.buffer.slice(0, this.cursor) + key.text.replace(/\n/g, " ") + this.buffer.slice(this.cursor);
        this.cursor += key.text.length;
        this.resetMenuOnEdit();
        break;
      case "backspace":
        if (this.cursor > 0) {
          this.buffer = this.buffer.slice(0, this.cursor - 1) + this.buffer.slice(this.cursor);
          this.cursor -= 1;
          this.resetMenuOnEdit();
        }
        break;
      case "delete":
        this.buffer = this.buffer.slice(0, this.cursor) + this.buffer.slice(this.cursor + 1);
        break;
      case "left":
        this.cursor = Math.max(0, this.cursor - 1);
        break;
      case "right":
        this.cursor = Math.min(this.buffer.length, this.cursor + 1);
        break;
      case "home":
      case "ctrl+a":
        this.cursor = 0;
        break;
      case "end":
      case "ctrl+e":
        this.cursor = this.buffer.length;
        break;
      case "ctrl+u":
        this.buffer = this.buffer.slice(this.cursor);
        this.cursor = 0;
        break;
      case "ctrl+k":
        this.buffer = this.buffer.slice(0, this.cursor);
        break;
      case "ctrl+w": {
        const head = this.buffer.slice(0, this.cursor).replace(/\S+\s*$/, "");
        this.buffer = head + this.buffer.slice(this.cursor);
        this.cursor = head.length;
        break;
      }
      case "ignore":
        // klik mouse / focus event: jangan sentuh isi kotak input, tapi gambar ulang
        // supaya terminal yang mengosongkan layar saat diklik langsung pulih.
        this.draw();
        return;
      case "ctrl+t":
        this.toggleExpandLast();
        return;
      case "pageup":
        this.scrollBy(Math.max(1, Math.floor((this.rows() - 6) * 0.8)));
        return;
      case "pagedown":
        this.scrollBy(-Math.max(1, Math.floor((this.rows() - 6) * 0.8)));
        return;
      case "up":
        if (this.busy) break;
        if (this.history.length) {
          this.historyIndex = Math.min(this.history.length - 1, this.historyIndex + 1);
          this.buffer = this.history[this.history.length - 1 - this.historyIndex];
          this.cursor = this.buffer.length;
        }
        break;
      case "down":
        if (this.busy) break;
        if (this.historyIndex > 0) {
          this.historyIndex -= 1;
          this.buffer = this.history[this.history.length - 1 - this.historyIndex];
          this.cursor = this.buffer.length;
        } else {
          this.historyIndex = -1;
          this.buffer = "";
          this.cursor = 0;
        }
        break;
      case "escape":
        if (this.scroll) {
          this.scroll = 0;
          break;
        }
        if (this.busy && typeof this.onCancel === "function") this.onCancel();
        break;
      case "tab": {
        const completed = completeSlash(this.buffer);
        if (completed) {
          this.buffer = completed;
          this.cursor = completed.length;
        }
        break;
      }
      case "ctrl+c": {
        if (this.busy) {
          if (typeof this.onCancel === "function") this.onCancel();
          this.add({ kind: "error", text: "dibatalkan (Ctrl+C)" });
          break;
        }
        this.exitRequested = true;
        if (this.pendingResolve) {
          const r = this.pendingResolve;
          this.pendingResolve = null;
          r("\u0003exit");
        }
        return;
      }
      case "ctrl+d":
        if (!this.buffer) {
          if (this.busy) break;
          if (this.pendingResolve) {
            const r = this.pendingResolve;
            this.pendingResolve = null;
            r("\u0003exit");
          }
          return;
        }
        break;
      case "enter": {
        if (this.busy) break;
        const text = this.buffer.trim();
        this.buffer = "";
        this.cursor = 0;
        this.scroll = 0;
        this.menuIndex = 0;
        this.menuDismissed = false;
        this.menuNavigated = false;
        if (!text) {
          this.draw();
          return;
        }
        if (this.history[this.history.length - 1] !== text) this.history.push(text);
        this.historyIndex = -1;
        const resolve = this.pendingResolve;
        this.pendingResolve = null;
        this.draw();
        if (resolve) resolve(text);
        return;
      }
      default:
        break;
    }
    this.draw();
  }
}

const SLASH = SLASH_COMMANDS.map((c) => c.cmd);

export function completeSlash(buffer) {
  const text = String(buffer || "");
  if (!text.startsWith("/")) return "";
  if (text.includes(" ")) return "";
  const hits = SLASH.filter((c) => c.startsWith(text));
  if (hits.length === 1) {
    const item = SLASH_COMMANDS.find((c) => c.cmd === hits[0]);
    return hits[0] + (item && item.arg ? " " : "");
  }
  if (hits.length > 1) {
    let prefix = hits[0];
    for (const h of hits) {
      while (!h.startsWith(prefix)) prefix = prefix.slice(0, -1);
    }
    return prefix;
  }
  return "";
}
