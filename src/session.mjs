import fs from "node:fs/promises";
import path from "node:path";
import { SESSION_DIR } from "./config.mjs";

export function newSessionId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

function fileOf(id) {
  return path.join(SESSION_DIR, String(id).replace(/[^a-zA-Z0-9._-]/g, "_") + ".json");
}

export async function saveSession(session) {
  await fs.mkdir(SESSION_DIR, { recursive: true, mode: 0o700 });
  const data = { ...session, updatedAt: new Date().toISOString() };
  await fs.writeFile(fileOf(data.id), JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  return data;
}

export async function loadSession(id) {
  const raw = await fs.readFile(fileOf(id), "utf8");
  return JSON.parse(raw);
}

export async function latestSession(workdir) {
  const items = await listSessions();
  const filtered = workdir ? items.filter((s) => s.workdir === workdir) : items;
  return filtered[0] || null;
}

export async function listSessions() {
  let names;
  try {
    names = await fs.readdir(SESSION_DIR);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const raw = JSON.parse(await fs.readFile(path.join(SESSION_DIR, name), "utf8"));
      out.push({
        id: raw.id,
        workdir: raw.workdir,
        model: raw.model,
        messages: Array.isArray(raw.messages) ? raw.messages.length : 0,
        updatedAt: raw.updatedAt || raw.createdAt || "",
        preview: String(raw.title || "").slice(0, 80),
      });
    } catch {
      /* lewati sesi rusak */
    }
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function removeSession(id) {
  await fs.rm(fileOf(id), { force: true });
}

/** Riwayat bersih (tanpa system prompt) untuk dilanjutkan ke sesi berikutnya. */
export function cleanHistory(messages) {
  return (messages || [])
    .filter((m) => m.role !== "system")
    .map((m) => {
      const out = { role: m.role, content: m.content ?? "" };
      if (Array.isArray(m.tool_calls) && m.tool_calls.length) out.tool_calls = m.tool_calls;
      if (m.tool_call_id) out.tool_call_id = m.tool_call_id;
      return out;
    });
}
