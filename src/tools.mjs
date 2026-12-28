import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { listMemory, readMemory, saveMemory } from "./memory.mjs";
import { listSkills, readSkill } from "./skills.mjs";

const execFileP = promisify(execFile);
const MAX_OUT = 16000;
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "vendor", ".venv", "__pycache__"]);

const DENY = [
  /(^|\s)sudo(\s|$)/,
  /(^|\s)shutdown(\s|$)|(^|\s)reboot(\s|$)/,
  /mkfs|dd\s+if=|\/dev\/(sd|nvme)/,
  /rm\s+-rf\s+\/(\s|$)/,
  /\.ssh|authorized_keys|credentials\.txt/,
  /(^|[\s'"=:])\.env(\.[\w-]+)?(\s|$|['"]|[;|&)])/,
];

const SENSITIVE_NAMES = new Set([
  "credentials.txt",
  "authorized_keys",
  "known_hosts",
  "id_rsa",
  "id_ed25519",
  ".npmrc",
  ".netrc",
  ".pgpass",
]);
const ALLOWED_ENV_TEMPLATES = new Set([".env.example", ".env.sample", ".env.template"]);

export const TOOLS = [
  {
    type: "function",
    function: {
      name: "bash",
      description: "Jalankan satu perintah shell di direktori kerja (cwd). Dilarang: sudo, shutdown, mkfs, akses file kredensial.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Perintah shell lengkap." },
          cwd: { type: "string", description: "Subdirektori kerja (opsional)." },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Baca file teks di dalam direktori kerja. Hasil diberi nomor baris.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          offset: { type: "integer", description: "Baris awal (1-indexed, opsional)." },
          limit: { type: "integer", description: "Jumlah baris maksimum (opsional)." },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Buat file baru atau timpa seluruh isi file teks (folder dibuat otomatis).",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description: "Ganti potongan teks persis di dalam file. oldText harus cocok tepat satu kali (kecuali replaceAll=true).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          oldText: { type: "string" },
          newText: { type: "string" },
          replaceAll: { type: "boolean" },
        },
        required: ["path", "oldText", "newText"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep",
      description: "Cari pola regex di file teks dalam direktori kerja. Hasil: path:baris: isi.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string" },
          path: { type: "string", description: "Folder/file awal (opsional, default root kerja)." },
          ignoreCase: { type: "boolean" },
          maxResults: { type: "integer" },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "Daftar isi sebuah direktori di dalam direktori kerja.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "glob",
      description: "Cari file dengan pola glob (mis. **/*.js) di dalam direktori kerja. Menghormati .gitignore sederhana; file kredensial tetap diblokir.",
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Pola glob, mis. src/**/*.mjs atau *.md." },
          path: { type: "string", description: "Folder awal (opsional, default root kerja)." },
          maxResults: { type: "integer", description: "Batas jumlah hasil (opsional, default 200)." },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "todo",
      description: "Kelola daftar rencana kerja di sesi ini (tersimpan di session.json). action: add (tambah tugas), toggle (tandai selesai/belum, butuh id), list (tampilkan).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["add", "toggle", "list"] },
          text: { type: "string", description: "Isi tugas (untuk add)." },
          id: { type: "integer", description: "Id tugas (untuk toggle)." },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description: "Ambil halaman web http/https lalu kembalikan teksnya (dipotong ~20 KB). Alamat lokal/internal (localhost, 127.x, 10.x, 192.168.x, 172.16-31.x, 169.254.x, ::1) ditolak.",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "URL http:// atau https://" } },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Cari informasi di web lewat provider pencarian yang dikonfigurasi (default tavily). Nonaktif jika API key pencarian belum diset.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          maxResults: { type: "integer", description: "Jumlah hasil (opsional, default 5)." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "skill",
      description: "Skills (prosedur tersimpan): action=list menampilkan daftar nama + deskripsi, action=read dengan name memuat isi lengkap SKILL.md. Baca skill yang cocok sebelum mengerjakan tugasnya.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "read"] },
          name: { type: "string", description: "Nama skill (untuk action=read)." },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "memory_save",
      description: "Simpan fakta proyek / preferensi user / keputusan ke memori lintas sesi (~/.vkagent-ai/memory/<nama>.md). mode: append (default, tidak menggandakan fakta yang sama) atau replace.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Nama file memori, mis. proyek atau preferensi (opsional, default catatan)." },
          content: { type: "string", description: "Fakta yang disimpan." },
          mode: { type: "string", enum: ["append", "replace"], description: "append (default) atau replace." },
        },
        required: ["content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "memory_list",
      description: "Daftar file memori yang tersimpan di ~/.vkagent-ai/memory (nama, ukuran, cuplikan).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "memory_read",
      description: "Baca isi lengkap satu file memori di ~/.vkagent-ai/memory.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Nama memori (tanpa .md), mis. proyek." },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_image",
      description: "Baca gambar PNG/JPEG di dalam direktori kerja dan lampirkan ke model sebagai image_url base64 (butuh model vision). Ukuran file dibatasi 2 MB.",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Path gambar PNG/JPEG di dalam workdir." } },
        required: ["path"],
      },
    },
  },
];

export const TOOL_NAMES = TOOLS.map((t) => t.function.name);

// ---------- read_image ----------

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

function detectImageMime(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  return "";
}

export async function readImageFile(input, workdir, { maxBytes = MAX_IMAGE_BYTES } = {}) {
  if (!input || !input.path) throw new Error("path kosong");
  const abs = await guardPath(input.path, workdir);
  const st = await fs.stat(abs).catch(() => null);
  if (!st || !st.isFile()) throw new Error(`file gambar tidak ditemukan: ${input.path}`);
  const limit = Math.max(1, Math.min(Number(maxBytes) || MAX_IMAGE_BYTES, MAX_IMAGE_BYTES));
  if (st.size > limit) throw new Error(`file gambar terlalu besar: ${st.size} byte (maks ${limit} byte)`);
  const buf = await fs.readFile(abs);
  const mime = detectImageMime(buf);
  if (!mime) throw new Error(`format gambar tidak didukung (hanya PNG/JPEG): ${input.path}`);
  const base64 = buf.toString("base64");
  return {
    path: path.relative(path.resolve(workdir), abs).split(path.sep).join("/"),
    mime,
    bytes: buf.length,
    data: base64,
    dataUrl: `data:${mime};base64,${base64}`,
  };
}

function trim(text) {
  const s = String(text ?? "");
  return s.length > MAX_OUT ? s.slice(0, MAX_OUT) + "\n... (dipotong)" : s;
}

export function safePath(input, workdir) {
  const root = path.resolve(workdir);
  const abs = path.resolve(root, String(input || "."));
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error(`path di luar workdir: ${input}`);
  return abs;
}

function isSensitive(relPath) {
  const parts = String(relPath || "").split(/[\\/]/).filter(Boolean);
  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === ".ssh") return true;
    if (SENSITIVE_NAMES.has(low)) return true;
    if (low === ".env") return true;
    if (low.startsWith(".env.") && !ALLOWED_ENV_TEMPLATES.has(low)) return true;
  }
  return false;
}

// Guard berlapis: cek leksikal (safePath), lalu resolve symlink (realpath) dan
// tolak path yang setelah di-resolve keluar dari workdir.
async function resolveSafePath(input, workdir, { forWrite = false } = {}) {
  const root = path.resolve(workdir);
  const rootReal = await fs.realpath(root).catch(() => root);
  const abs = safePath(input, workdir);

  if (forWrite) {
    try {
      const st = await fs.lstat(abs);
      if (st.isSymbolicLink()) throw new Error(`path symlink ditolak untuk ditulis: ${input}`);
    } catch (err) {
      if (err.code !== "ENOENT" && err.code !== "ENOTDIR") throw err;
    }
  }

  let existing = abs;
  const tail = [];
  for (;;) {
    try {
      await fs.lstat(existing);
      break;
    } catch (err) {
      if (err.code !== "ENOENT" && err.code !== "ENOTDIR") throw err;
      const parent = path.dirname(existing);
      if (parent === existing) break;
      tail.unshift(path.basename(existing));
      existing = parent;
    }
  }

  let realExisting;
  try {
    realExisting = await fs.realpath(existing);
  } catch {
    throw new Error(`path tidak bisa di-resolve (symlink rusak?): ${input}`);
  }
  const real = tail.length ? path.join(realExisting, ...tail) : realExisting;
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    throw new Error(`path di luar workdir: ${input}`);
  }
  return real;
}

async function guardPath(input, workdir, opts = {}) {
  const abs = await resolveSafePath(input, workdir, opts);
  const root = path.resolve(workdir);
  const rootReal = await fs.realpath(root).catch(() => root);
  const rel = path.relative(rootReal, abs);
  if (isSensitive(rel) || isSensitive(String(input || ""))) {
    throw new Error(`akses file kredensial ditolak kebijakan keamanan: ${input}`);
  }
  return abs;
}

async function walkFiles(dir, out, depth = 0) {
  if (depth > 6) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    if (isSensitive(e.name)) continue;
    if (SKIP_DIRS.has(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walkFiles(abs, out, depth + 1);
    else if (e.isFile()) out.push(abs);
  }
}

async function grepFiles({ pattern, path: start, ignoreCase, maxResults }, workdir) {
  const flags = ignoreCase ? "i" : "";
  const re = new RegExp(String(pattern), flags);
  const root = await guardPath(start || ".", workdir);
  const stat = await fs.stat(root);
  const files = [];
  if (stat.isDirectory()) await walkFiles(root, files);
  else files.push(root);
  const hits = [];
  const limit = Math.max(1, Math.min(200, Number(maxResults) || 60));
  for (const file of files) {
    let text;
    try {
      const buf = await fs.readFile(file);
      if (buf.includes(0)) continue;
      if (buf.length > 1024 * 1024) continue;
      text = buf.toString("utf8");
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (re.test(lines[i])) {
        hits.push(`${path.relative(workdir, file)}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
        if (hits.length >= limit) return hits.join("\n") + "\n... (dipotong)";
      }
    }
  }
  return hits.join("\n") || "(tidak ada yang cocok)";
}

// ---------- glob ----------

function globToRegex(pattern) {
  const p = String(pattern || "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
  let out = "";
  for (let i = 0; i < p.length; i += 1) {
    const c = p[i];
    if (c === "*") {
      if (p[i + 1] === "*") {
        if (p[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 2;
        } else {
          out += ".*";
          i += 1;
        }
      } else {
        out += "[^/]*";
      }
    } else if (c === "?") {
      out += "[^/]";
    } else if (c === "{") {
      const end = p.indexOf("}", i + 1);
      if (end > i) {
        const alts = p.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"));
        out += "(?:" + alts.join("|") + ")";
        i = end;
      } else {
        out += "\\{";
      }
    } else if (".+^$()|[]\\".includes(c)) {
      out += "\\" + c;
    } else {
      out += c;
    }
  }
  return new RegExp("^" + out + "$");
}

async function loadGitignore(root) {
  const rules = [];
  let raw;
  try {
    raw = await fs.readFile(path.join(root, ".gitignore"), "utf8");
  } catch {
    return rules;
  }
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || t.startsWith("!")) continue;
    const dirOnly = t.endsWith("/");
    const pat = t.replace(/^\//, "").replace(/\/$/, "");
    if (!pat) continue;
    const anchored = t.startsWith("/") || pat.includes("/");
    rules.push({ re: globToRegex(pat), dirOnly, anchored, base: path.basename(pat) });
  }
  return rules;
}

function isGitignored(rel, isDir, rules) {
  const relPosix = rel.split(path.sep).join("/");
  const base = path.basename(rel);
  for (const r of rules) {
    if (r.dirOnly && !isDir) continue;
    if (r.anchored ? r.re.test(relPosix) : r.re.test(base) || r.re.test(relPosix)) return true;
  }
  return false;
}

async function walkGlob(dir, root, out, rules, depth = 0) {
  if (depth > 10) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    if (SKIP_DIRS.has(e.name)) continue;
    if (isSensitive(e.name)) continue;
    const abs = path.join(dir, e.name);
    const rel = path.relative(root, abs);
    if (e.isDirectory()) {
      if (isGitignored(rel, true, rules)) continue;
      await walkGlob(abs, root, out, rules, depth + 1);
    } else if (e.isFile()) {
      if (isGitignored(rel, false, rules)) continue;
      out.push(rel.split(path.sep).join("/"));
    }
  }
}

async function globFiles({ pattern, path: start, maxResults }, workdir) {
  if (!String(pattern || "").trim()) return "error: pattern kosong";
  const root = await guardPath(start || ".", workdir);
  const base = path.resolve(workdir);
  const rootReal = await fs.realpath(base).catch(() => base);
  const rules = await loadGitignore(rootReal);
  const files = [];
  await walkGlob(root, rootReal, files, rules);
  const re = globToRegex(pattern);
  const bare = !String(pattern).includes("/");
  const limit = Math.max(1, Math.min(1000, Number(maxResults) || 200));
  const hits = files.filter((f) => re.test(f) || (bare && re.test(path.posix.basename(f)))).sort();
  if (!hits.length) return "(tidak ada file yang cocok)";
  const shown = hits.slice(0, limit);
  return shown.join("\n") + (hits.length > limit ? `\n... (${hits.length - limit} lainnya dipotong)` : "");
}

// ---------- todo ----------

function todoHandle(action, input, todoStore) {
  const items = todoStore.items;
  if (action === "list" || !action) {
    if (!items.length) return "(daftar todo kosong)";
    return items.map((t) => `[${t.done ? "x" : " "}] #${t.id} ${t.text}`).join("\n");
  }
  if (action === "add") {
    const text = String(input.text || "").trim();
    if (!text) return "error: text kosong";
    const id = items.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0) + 1;
    items.push({ id, text: text.slice(0, 500), done: false });
    return `OK: todo #${id} ditambahkan: ${text.slice(0, 200)}`;
  }
  if (action === "toggle") {
    const id = Number(input.id);
    const hit = items.find((t) => Number(t.id) === id);
    if (!hit) return `error: todo #${input.id} tidak ditemukan`;
    hit.done = !hit.done;
    return `OK: todo #${hit.id} -> ${hit.done ? "selesai" : "belum selesai"}`;
  }
  return `error: action tidak dikenal: ${action} (pakai add/toggle/list)`;
}

// ---------- web_fetch / web_search ----------

const MAX_WEB_CHARS = 20000;

export function isBlockedAddress(ip) {
  const addr = String(ip || "").toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = addr.startsWith("::ffff:") ? addr.slice(7) : addr;
  if (net.isIPv4(mapped)) {
    const [a, b] = mapped.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(addr)) {
    if (addr === "::1" || addr === "::") return true;
    if (addr.startsWith("fe80:") || addr.startsWith("fc") || addr.startsWith("fd")) return true;
    return false;
  }
  return false;
}

export function isBlockedHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (isBlockedAddress(host)) return true;
  if (/^(127|10|192\.168|169\.254)\./.test(host)) return true;
  return false;
}

export function validateFetchUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch {
    throw new Error("URL tidak valid");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("hanya URL http/https yang diizinkan");
  if (u.username || u.password) throw new Error("URL dengan kredensial ditolak");
  if (isBlockedHost(u.hostname)) throw new Error(`alamat internal ditolak: ${u.hostname}`);
  return u;
}

export function htmlToText(html) {
  let s = String(html || "");
  s = s.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  s = s.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  return s.replace(/[ \t\f\v]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function readLimitedBody(res, maxBytes = 400000) {
  const reader = res.body?.getReader?.();
  if (!reader) return String(await res.text()).slice(0, maxBytes);
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    chunks.push(Buffer.from(value));
    if (total >= maxBytes) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  return Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8");
}

async function webFetch({ url }, timeoutMs) {
  let current = validateFetchUrl(url).toString();
  const deadline = Date.now() + Math.max(3000, Math.min(Number(timeoutMs) || 20000, 30000));
  for (let hop = 0; hop < 4; hop += 1) {
    const target = new URL(current);
    let addrs;
    try {
      addrs = await dns.lookup(target.hostname, { all: true });
    } catch {
      throw new Error(`host tidak bisa di-resolve: ${target.hostname}`);
    }
    if (!addrs.length || addrs.some((a) => isBlockedAddress(a.address))) {
      throw new Error(`alamat internal ditolak: ${target.hostname}`);
    }
    const left = deadline - Date.now();
    if (left <= 0) throw new Error("timeout");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), left);
    let res;
    try {
      res = await fetch(current, {
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "user-agent": "vkagent-ai/1.7.0 (+web_fetch)", accept: "text/html,text/plain,application/json,application/xml;q=0.9,*/*;q=0.5" },
      });
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === "AbortError") throw new Error("timeout");
      throw new Error(`gagal mengambil URL: ${err.message}`);
    }
    clearTimeout(timer);
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location"), current).toString();
      validateFetchUrl(current);
      continue;
    }
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (res.body && !/text\/|json|xml|javascript|x-www-form-urlencoded/.test(type)) {
      await res.body.cancel?.().catch(() => {});
      return `(konten bukan teks: ${type || "tidak diketahui"}, HTTP ${res.status})`;
    }
    const raw = await readLimitedBody(res);
    const text = /html/.test(type) || /<html|<body|<div|<p\b/i.test(raw) ? htmlToText(raw) : raw.trim();
    const clipped = text.length > MAX_WEB_CHARS ? text.slice(0, MAX_WEB_CHARS) + "\n... (dipotong)" : text;
    return `HTTP ${res.status} ${res.url || current}\n${clipped || "(kosong)"}`;
  }
  throw new Error("terlalu banyak redirect");
}

function searchConfigFrom(cfg) {
  const c = cfg || {};
  return {
    provider: String(c.searchProvider || "tavily").toLowerCase(),
    apiKey: String(c.searchApiKey || ""),
    endpoint: String(c.searchEndpoint || "").replace(/\/+$/, ""),
  };
}

async function webSearch({ query, maxResults }, cfg, timeoutMs) {
  const q = String(query || "").trim();
  if (!q) return "error: query kosong";
  const { provider, apiKey, endpoint } = searchConfigFrom(cfg);
  if (!apiKey) {
    return (
      "error: web_search nonaktif — API key pencarian belum diset. " +
      "Atur lewat: vkagent-ai config set searchApiKey <key> (atau env VKAGENT_AI_SEARCH_API_KEY)."
    );
  }
  const count = Math.max(1, Math.min(10, Number(maxResults) || 5));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(3000, Math.min(Number(timeoutMs) || 20000, 30000)));
  try {
    let data;
    if (provider === "brave") {
      const base = endpoint || "https://api.search.brave.com/res/v1/web/search";
      const res = await fetch(`${base}?q=${encodeURIComponent(q)}&count=${count}`, {
        signal: ctrl.signal,
        headers: { accept: "application/json", "x-subscription-token": apiKey },
      });
      if (!res.ok) return `error: web_search gagal (HTTP ${res.status})`;
      data = await res.json();
      const items = (data.web?.results || []).slice(0, count).map((r) => ({ title: r.title, url: r.url, snippet: r.description }));
      return formatSearch(q, items);
    }
    const base = endpoint || "https://api.tavily.com/search";
    const res = await fetch(base, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api_key: apiKey, query: q, max_results: count, search_depth: "basic" }),
    });
    if (!res.ok) return `error: web_search gagal (HTTP ${res.status})`;
    data = await res.json();
    const items = (data.results || []).slice(0, count).map((r) => ({ title: r.title, url: r.url, snippet: r.content || r.snippet }));
    return formatSearch(q, items);
  } catch (err) {
    if (err?.name === "AbortError") return "error: web_search timeout";
    return "error: web_search gagal (jaringan/provider)";
  } finally {
    clearTimeout(timer);
  }
}

function formatSearch(query, items) {
  if (!items.length) return `(tidak ada hasil untuk: ${query})`;
  return items
    .map((r, i) => `${i + 1}. ${String(r.title || "(tanpa judul)").trim()}\n   ${r.url || ""}\n   ${String(r.snippet || "").replace(/\s+/g, " ").trim().slice(0, 300)}`)
    .join("\n");
}

export async function execTool(
  name,
  args,
  {
    workdir = process.cwd(),
    allowBash = true,
    timeoutMs = 120000,
    todoStore,
    cfg,
    search,
    skillDir,
    memoryDir,
    vision = true,
    imageSink,
  } = {}
) {
  const input = args && typeof args === "object" ? args : {};
  try {
    if (name === "bash") {
      if (!allowBash) return "error: tool bash dimatikan (allowBash: false)";
      const command = String(input.command || "");
      if (!command.trim()) return "error: command kosong";
      const banned = DENY.find((re) => re.test(command));
      if (banned) return `error: perintah ditolak kebijakan keamanan (${banned})`;
      const cwd = input.cwd ? await resolveSafePath(input.cwd, workdir) : await fs.realpath(path.resolve(workdir)).catch(() => path.resolve(workdir));
      const { stdout, stderr } = await execFileP("bash", ["-lc", command], {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
      });
      return trim([stdout, stderr].filter(Boolean).join("\n") || "(tanpa output)");
    }
    if (name === "read_file") {
      const abs = await guardPath(input.path, workdir);
      const raw = await fs.readFile(abs, "utf8");
      const lines = raw.split(/\r?\n/);
      const offset = Math.max(1, Number(input.offset) || 1);
      const limit = Number(input.limit) ? Number(input.limit) : lines.length;
      const slice = lines.slice(offset - 1, offset - 1 + limit);
      const numbered = slice.map((l, i) => `${offset + i}\t${l}`).join("\n");
      return trim(numbered || "(file kosong)");
    }
    if (name === "write_file") {
      const abs = await guardPath(input.path, workdir, { forWrite: true });
      const content = String(input.content ?? "");
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, "utf8");
      return `OK: ${path.relative(workdir, abs)} ditulis (${content.length} karakter)`;
    }
    if (name === "edit_file") {
      const abs = await guardPath(input.path, workdir, { forWrite: true });
      const oldText = String(input.oldText ?? "");
      const newText = String(input.newText ?? "");
      if (!oldText) return "error: oldText kosong";
      const before = await fs.readFile(abs, "utf8");
      const occurrences = before.split(oldText).length - 1;
      if (occurrences === 0) return "error: oldText tidak ditemukan di file (baca ulang file dulu)";
      if (occurrences > 1 && !input.replaceAll) return `error: oldText cocok ${occurrences} kali; perjelas teksnya atau pakai replaceAll=true`;
      const after = input.replaceAll ? before.split(oldText).join(newText) : before.replace(oldText, () => newText);
      await fs.writeFile(abs, after, "utf8");
      return `OK: ${path.relative(workdir, abs)} diubah (${occurrences} penggantian)`;
    }
    if (name === "grep") {
      if (!input.pattern) return "error: pattern kosong";
      return trim(await grepFiles(input, workdir));
    }
    if (name === "list_dir") {
      const abs = await guardPath(input.path || ".", workdir);
      const entries = await fs.readdir(abs, { withFileTypes: true });
      return trim(entries.map((e) => (e.isDirectory() ? e.name + "/" : e.name)).sort().join("\n") || "(kosong)");
    }
    if (name === "glob") {
      return trim(await globFiles(input, workdir));
    }
    if (name === "todo") {
      const store = todoStore || { items: [] };
      if (!Array.isArray(store.items)) store.items = [];
      return todoHandle(input.action, input, store);
    }
    if (name === "web_fetch") {
      return trim(await webFetch(input, timeoutMs));
    }
    if (name === "web_search") {
      return trim(await webSearch(input, search || cfg, timeoutMs));
    }
    if (name === "skill") {
      const action = String(input.action || "list").toLowerCase();
      const opts = skillDir ? { homeSkillsDir: skillDir } : {};
      if (action === "list") {
        const items = await listSkills(workdir, opts);
        if (!items.length) return "(belum ada skill di ~/.vkagent-ai/skills atau <workdir>/.vkagent-ai/skills)";
        return items.map((s) => `- ${s.name} [${s.source}]: ${s.description}`).join("\n");
      }
      if (action === "read") {
        if (!input.name) return "error: name kosong (pakai action=list untuk melihat daftar skill)";
        try {
          const s = await readSkill(input.name, workdir, opts);
          return trim(`# Skill: ${s.name} (${s.source})\nDeskripsi: ${s.description}\n\n${s.content}`);
        } catch (err) {
          if (err.code === "SKILL_NOT_FOUND") return `error: ${err.message}. Lihat daftar: skill action=list`;
          throw err;
        }
      }
      return `error: action tidak dikenal: ${action} (pakai list/read)`;
    }
    if (name === "memory_save") {
      const out = await saveMemory({ name: input.name, content: input.content, mode: input.mode }, { memoryDir });
      if (out.unchanged) return `OK: fakta sudah ada di memori ${out.file} (tidak digandakan)`;
      return `OK: memori ${out.file} disimpan (${out.bytes} byte)`;
    }
    if (name === "memory_list") {
      const items = await listMemory({ memoryDir });
      if (!items.length) return "(belum ada memori di ~/.vkagent-ai/memory)";
      return items.map((m) => `${m.name}.md  ${m.bytes} byte  ${m.preview ? "- " + m.preview : ""}`.trimEnd()).join("\n");
    }
    if (name === "memory_read") {
      const item = await readMemory(input.name, { memoryDir });
      return item.content || "(kosong)";
    }
    if (name === "read_image") {
      if (vision === false) {
        return "error: read_image nonaktif — model/gateway tidak mendukung vision (set config vision true untuk mengaktifkan)";
      }
      const img = await readImageFile(input, workdir);
      if (Array.isArray(imageSink)) imageSink.push(img);
      const attached = Array.isArray(imageSink) ? " dan dilampirkan ke model sebagai image_url base64" : " (base64 tidak dicetak di output teks)";
      return `OK: gambar ${img.path} (${img.mime}, ${img.bytes} byte) dibaca${attached}.`;
    }
    return `error: tool tidak dikenal: ${name}`;
  } catch (err) {
    return `error: ${err.message}`;
  }
}
