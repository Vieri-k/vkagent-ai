import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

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
];

export const TOOL_NAMES = TOOLS.map((t) => t.function.name);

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

export async function execTool(name, args, { workdir = process.cwd(), allowBash = true, timeoutMs = 120000 } = {}) {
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
    return `error: tool tidak dikenal: ${name}`;
  } catch (err) {
    return `error: ${err.message}`;
  }
}
