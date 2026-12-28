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

// Gambar base64 (read_image) tidak ikut disimpan ke session.json supaya file sesi tetap kecil.
function stripImages(messages) {
  if (!Array.isArray(messages)) return messages;
  return messages.map((m) => {
    if (!Array.isArray(m.content)) return m;
    return {
      ...m,
      content: m.content.map((p) =>
        p?.type === "image_url" ? { type: "text", text: "[gambar dilampirkan lewat read_image]" } : p
      ),
    };
  });
}

export async function saveSession(session) {
  await fs.mkdir(SESSION_DIR, { recursive: true, mode: 0o700 });
  const data = {
    ...session,
    messages: stripImages(session.messages),
    updatedAt: new Date().toISOString(),
  };
  await fs.writeFile(fileOf(data.id), JSON.stringify(data, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  return data;
}

export async function loadSession(id) {
  const raw = await fs.readFile(fileOf(id), "utf8");
  return JSON.parse(raw);
}

/**
 * Cari sesi dari id yang diketik pengguna: id lengkap, atau potongan awal yang unik
 * (mis. 20261227-2217 -> 20261227-221711-k6qj). Hasil: { session } atau { error, code }.
 */
export async function findSession(id) {
  const want = String(id || "").trim();
  if (!want) {
    return { error: "Id sesi kosong. Contoh: vkagent-ai --session 20261227-221711-k6qj continue", code: 2 };
  }
  const items = await listSessions();
  const exact = items.find((s) => s.id === want);
  if (exact) return { session: await loadSession(exact.id) };
  const matches = items.filter((s) => String(s.id).startsWith(want));
  if (matches.length === 1) return { session: await loadSession(matches[0].id) };
  if (matches.length > 1) {
    return {
      error:
        `Id sesi "${want}" cocok dengan ${matches.length} sesi: ` +
        matches.map((m) => m.id).join(", ") +
        ". Tulis id yang lebih lengkap.",
      code: 2,
    };
  }
  return {
    error:
      `Sesi "${want}" tidak ditemukan. Lihat daftar: vkagent-ai sessions list ` +
      "(sesi tanpa percakapan tidak disimpan; jalankan vkagent-ai lalu kirim satu pesan dulu).",
    code: 1,
  };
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

/** Masih adakah berkas sesi ini di disk? Dipakai untuk mendeteksi sesi yang dihapus saat terminal terbuka. */
export async function sessionExists(id) {
  try {
    await fs.access(fileOf(id));
    return true;
  } catch {
    return false;
  }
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
