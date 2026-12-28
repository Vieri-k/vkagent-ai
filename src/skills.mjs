/**
 * Skills vkagent-ai: prosedur tersimpan dalam bentuk folder + SKILL.md.
 * Lokasi: ~/.vkagent-ai/skills/<nama>/SKILL.md dan <workdir>/.vkagent-ai/skills/<nama>/SKILL.md.
 * Yang masuk system prompt hanya daftar ringkas (nama + deskripsi); isi lengkap dibaca
 * on-demand lewat tool `skill` (action list/read).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
export const SKILL_MAX_CHARS = 24000;
export const SKILLS_SUMMARY_LIMIT = 4000;

// Nama yang tidak boleh dipakai sebagai nama skill (kredensial / folder sensitif).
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

/** Folder skill yang dibaca, urut dari prioritas terendah ke tertinggi (proyek menang). */
export function skillDirs(workdir, { homeSkillsDir } = {}) {
  const home = homeSkillsDir ? path.resolve(homeSkillsDir) : path.join(homeDir(), "skills");
  const project = path.join(path.resolve(workdir || process.cwd()), ".vkagent-ai", "skills");
  return [home, project];
}

export function safeSkillName(input) {
  const name = String(input ?? "").trim();
  if (!name) throw new Error("nama skill kosong");
  if (name.includes("/") || name.includes("\\") || name.includes("..")) {
    throw new Error(`nama skill tidak valid (path tidak diizinkan): ${input}`);
  }
  if (!SKILL_NAME_RE.test(name)) throw new Error(`nama skill tidak valid: ${input}`);
  const low = name.toLowerCase();
  if (FORBIDDEN_NAMES.has(low) || low.startsWith(".env.")) {
    throw new Error(`nama skill ditolak kebijakan keamanan: ${input}`);
  }
  return name;
}

function parseSkill(raw, fallbackName) {
  const text = String(raw ?? "");
  let name = fallbackName;
  let description = "";
  let body = text;
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fm) {
    body = text.slice(fm[0].length);
    for (const line of fm[1].split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_-]+)\s*:\s*(.*)\s*$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const val = m[2].replace(/^["']|["']$/g, "").trim();
      if (key === "name" && val) name = val;
      if (key === "description" && val) description = val;
    }
  }
  if (!description) {
    const first = body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("#"));
    description = (first || "(tanpa deskripsi)").slice(0, 160);
  }
  return { name, description: description.slice(0, 240), body: body.trim() };
}

async function readSkillFile(dir, name) {
  const root = path.resolve(dir);
  const file = path.join(root, name, "SKILL.md");
  let real;
  try {
    real = await fs.realpath(file);
  } catch {
    return null;
  }
  const rootReal = await fs.realpath(root).catch(() => root);
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    throw new Error(`skill di luar folder skill ditolak: ${name}`);
  }
  const st = await fs.stat(real);
  if (!st.isFile()) return null;
  if (st.size > 512 * 1024) throw new Error(`SKILL.md terlalu besar (>512 KB): ${name}`);
  const raw = await fs.readFile(real, "utf8");
  return { raw, path: real };
}

/** Daftar skill yang tersedia (proyek menimpa skill home dengan nama sama). */
export async function listSkills(workdir, opts = {}) {
  const dirs = skillDirs(workdir, opts);
  const found = new Map();
  for (const dir of dirs) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (e.name.startsWith(".")) continue;
      let name;
      try {
        name = safeSkillName(e.name);
      } catch {
        continue;
      }
      const got = await readSkillFile(dir, name).catch(() => null);
      if (!got) continue;
      const parsed = parseSkill(got.raw, name);
      found.set(name, {
        name,
        description: parsed.description,
        source: dir === dirs[dirs.length - 1] ? "proyek" : "home",
        path: got.path,
      });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Isi lengkap satu skill (dipakai tool `skill` action=read). */
export async function readSkill(inputName, workdir, opts = {}) {
  const name = safeSkillName(inputName);
  const dirs = skillDirs(workdir, opts);
  for (let i = dirs.length - 1; i >= 0; i -= 1) {
    const got = await readSkillFile(dirs[i], name).catch((err) => {
      if (/ditolak|terlalu besar/.test(err.message)) throw err;
      return null;
    });
    if (!got) continue;
    const parsed = parseSkill(got.raw, name);
    let content = parsed.body || "(SKILL.md kosong)";
    if (content.length > SKILL_MAX_CHARS) {
      content = content.slice(0, SKILL_MAX_CHARS) + "\n... (SKILL.md dipotong)";
    }
    return {
      name: parsed.name || name,
      description: parsed.description,
      source: i === dirs.length - 1 ? "proyek" : "home",
      content,
    };
  }
  const err = new Error(`skill tidak ditemukan: ${name}`);
  err.code = "SKILL_NOT_FOUND";
  throw err;
}

/** Daftar ringkas (nama + deskripsi) untuk system prompt. Kosong bila tidak ada skill. */
export async function skillSummary(workdir, opts = {}) {
  const items = await listSkills(workdir, opts).catch(() => []);
  if (!items.length) return "";
  let out = "";
  for (const s of items) {
    const line = `- ${s.name} [${s.source}]: ${s.description}`;
    if (out.length + line.length + 1 > SKILLS_SUMMARY_LIMIT) {
      out += "\n... (daftar skill dipotong)";
      break;
    }
    out += (out ? "\n" : "") + line;
  }
  return out;
}
