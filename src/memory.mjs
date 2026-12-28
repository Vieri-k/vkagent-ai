/**
 * Memory vkagent-ai: fakta proyek / preferensi user / keputusan yang bertahan lintas sesi.
 * Disimpan sebagai file markdown di ~/.vkagent-ai/memory/<nama>.md.
 * Yang masuk system prompt hanya ringkasan maks ~2 KB (bukan dump seluruh memori).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const MEMORY_SUMMARY_LIMIT = 2048;
export const MEMORY_MAX_FILE_BYTES = 64 * 1024;
const MEMORY_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

const FORBIDDEN_NAMES = new Set([
  ".ssh",
  ".git",
  ".env",
  "credentials.txt",
  "authorized_keys",
  "known_hosts",
  "id_rsa",
  "id_ed25519",
  ".npmrc",
  ".netrc",
  ".pgpass",
]);

function homeDir() {
  return process.env.VKAGENT_AI_HOME || path.join(os.homedir(), ".vkagent-ai");
}

export function memoryDirOf(opts = {}) {
  return opts.memoryDir ? path.resolve(opts.memoryDir) : path.join(homeDir(), "memory");
}

/** Nama file memori yang aman: tanpa path, tanpa nama kredensial. Hasil: "<nama>.md". */
export function safeMemoryFileName(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return "catatan.md";
  if (raw.includes("/") || raw.includes("\\") || raw.includes("..")) {
    throw new Error(`nama memori tidak valid (path tidak diizinkan): ${input}`);
  }
  const base = raw.replace(/\.md$/i, "");
  if (!MEMORY_NAME_RE.test(base)) throw new Error(`nama memori tidak valid: ${input}`);
  const low = base.toLowerCase();
  if (FORBIDDEN_NAMES.has(low) || FORBIDDEN_NAMES.has(low + ".md") || low.startsWith(".env.")) {
    throw new Error(`nama memori ditolak kebijakan keamanan: ${input}`);
  }
  return base + ".md";
}

async function memoryFile(input, opts) {
  const dir = memoryDirOf(opts);
  const file = path.join(dir, safeMemoryFileName(input));
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const dirReal = await fs.realpath(dir).catch(() => dir);
  const checkReal = async (p) => {
    const real = await fs.realpath(p);
    if (real !== dirReal && !real.startsWith(dirReal + path.sep)) {
      throw new Error(`path memori di luar folder memori ditolak: ${input}`);
    }
    return real;
  };
  try {
    const real = await checkReal(file);
    return { dir, file: real, exists: true };
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  return { dir, file, exists: false };
}

export async function listMemory(opts = {}) {
  const dir = memoryDirOf(opts);
  let names;
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names.sort()) {
    if (!name.endsWith(".md")) continue;
    const file = path.join(dir, name);
    try {
      const st = await fs.stat(file);
      if (!st.isFile()) continue;
      const raw = await fs.readFile(file, "utf8");
      const preview = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || "";
      out.push({ name: name.replace(/\.md$/i, ""), file: name, bytes: st.size, preview: preview.slice(0, 120) });
    } catch {
      /* lewati file rusak */
    }
  }
  return out;
}

export async function readMemory(name, opts = {}) {
  const target = await memoryFile(name, opts);
  if (!target.exists) {
    const err = new Error(`memori tidak ditemukan: ${String(name || "catatan")}`);
    err.code = "MEMORY_NOT_FOUND";
    throw err;
  }
  const raw = await fs.readFile(target.file, "utf8");
  return { name: path.basename(target.file, ".md"), content: raw.replace(/\s+$/, "") };
}

/** Simpan fakta ke memori. mode: append (default, hindari duplikat) atau replace. */
export async function saveMemory({ name, content, mode } = {}, opts = {}) {
  const text = String(content ?? "").trim();
  if (!text) throw new Error("content kosong");
  const target = await memoryFile(name, opts);
  const how = String(mode || "append").toLowerCase() === "replace" ? "replace" : "append";
  let next;
  if (how === "replace") {
    next = text + "\n";
  } else if (target.exists) {
    const before = await fs.readFile(target.file, "utf8");
    if (before.includes(text)) {
      return { file: path.basename(target.file), bytes: Buffer.byteLength(before), unchanged: true };
    }
    next = before.replace(/\s*$/, "") + "\n- " + text + "\n";
  } else {
    next = "- " + text + "\n";
  }
  if (Buffer.byteLength(next) > MEMORY_MAX_FILE_BYTES) {
    throw new Error(`memori terlalu besar (maks ${MEMORY_MAX_FILE_BYTES} byte); pecah ke beberapa nama atau ringkas isinya`);
  }
  await fs.writeFile(target.file, next, { encoding: "utf8", mode: 0o600 });
  return { file: path.basename(target.file), bytes: Buffer.byteLength(next), unchanged: false };
}

/**
 * Ringkasan memori untuk system prompt: semua file .md digabung, dipotong maks 2 KB.
 * Bukan dump: hanya fakta ringkas yang dibutuhkan agent di awal sesi.
 */
export async function memorySummary(opts = {}) {
  const items = await listMemory(opts).catch(() => []);
  if (!items.length) return "";
  const parts = [];
  for (const item of items) {
    try {
      const raw = (await readMemory(item.name, opts)).content.trim();
      if (!raw) continue;
      parts.push(`## ${item.name}\n${raw}`);
    } catch {
      /* lewati */
    }
  }
  if (!parts.length) return "";
  let text = parts.join("\n\n");
  if (text.length > MEMORY_SUMMARY_LIMIT) {
    text = text.slice(0, MEMORY_SUMMARY_LIMIT) + "\n... (memori dipotong, maks 2 KB; baca lengkap dengan memory_read)";
  }
  return text;
}
