import fs from "node:fs/promises";
import path from "node:path";
import { chatCompletion } from "./llm.mjs";
import { memorySummary } from "./memory.mjs";
import { skillSummary } from "./skills.mjs";
import { TOOLS, execTool } from "./tools.mjs";

export const SYSTEM_PROMPT = [
  "Kamu VK Agent CLI, coding agent di terminal yang bekerja langsung di direktori proyek user.",
  "Tool yang tersedia: bash, read_file, write_file, edit_file, grep, list_dir, glob, todo, web_fetch, web_search, skill, memory_save, memory_list, memory_read, read_image.",
  "Cara kerja: baca dulu file yang relevan sebelum mengubah, gunakan edit_file untuk perubahan kecil, write_file hanya untuk file baru atau tulis ulang total.",
  "Pakai glob untuk mencari file dengan pola, todo (add/toggle/list) untuk merencanakan tugas panjang, web_fetch/web_search untuk cek dokumentasi atau informasi terbaru (web_search nonaktif bila API key belum diset).",
  "Kalau ada skill yang cocok di daftar skill, muat isi lengkapnya dengan tool skill (action=read, name=<nama>) sebelum mulai kerja dan ikuti prosedurnya.",
  "Fakta proyek/preferensi user yang penting bisa disimpan dengan memory_save; baca lengkap dengan memory_read, lihat daftar dengan memory_list. Jangan simpan rahasia/kredensial ke memori.",
  "Untuk memeriksa gambar/screenshot PNG/JPEG di dalam workdir, pakai read_image (butuh model vision; ukuran dibatasi 2 MB).",
  "Beberapa tool yang saling lepas dalam satu langkah dijalankan paralel; tetap periksa hasil tiap tool sebelum menyimpulkan.",
  "Kalau ada AGENTS.md di direktori kerja, ikuti aturannya.",
  "Setelah mengubah kode, jalankan test/pemeriksaan terkait lewat bash untuk memastikan tidak rusak.",
  "Aturan: jangan pakai sudo, jangan ubah konfigurasi sistem, jangan pernah menampilkan isi file kredensial atau API key.",
  "Jawab ringkas dalam bahasa user. Kalau tugas selesai, akhiri dengan ringkasan maksimal 5 baris dan sebut file yang diubah.",
].join("\n");

export const AGENTS_MD_LIMIT = 8192;
export const SUMMARY_PREFIX = "[Ringkasan riwayat sesi sebelumnya]";
export const SUMMARY_MAX_CHARS = 4000;

/** Baca AGENTS.md dari workdir (kalau ada), maksimal 8 KB supaya konteks tidak dibanjiri. */
export async function loadAgentsMd(workdir) {
  try {
    const file = path.join(workdir, "AGENTS.md");
    const st = await fs.stat(file);
    if (!st.isFile()) return "";
    const raw = await fs.readFile(file, "utf8");
    if (raw.length > AGENTS_MD_LIMIT) {
      return raw.slice(0, AGENTS_MD_LIMIT) + "\n... (AGENTS.md dipotong: melebihi 8 KB)";
    }
    return raw;
  } catch {
    return "";
  }
}

export async function buildSystemPrompt(workdir, cfg = {}) {
  const opts = {
    ...(cfg.skillDir ? { homeSkillsDir: cfg.skillDir } : {}),
    ...(cfg.memoryDir ? { memoryDir: cfg.memoryDir } : {}),
  };
  const [agents, skills, memory] = await Promise.all([
    loadAgentsMd(workdir),
    skillSummary(workdir, opts),
    memorySummary(opts),
  ]);
  const parts = [SYSTEM_PROMPT];
  if (skills.trim()) {
    parts.push(
      `# Skill tersedia (daftar ringkas)\n${skills.trim()}\n` +
        "Muat isi lengkap skill yang cocok dengan tool skill (action=read, name=<nama>) sebelum mengerjakan tugasnya."
    );
  }
  if (memory.trim()) {
    parts.push(
      `# Memori lintas sesi (ringkasan, maks 2 KB)\n${memory.trim()}\n` +
        "Simpan fakta baru yang penting dengan memory_save; jangan pernah menyimpan kredensial."
    );
  }
  if (agents.trim()) {
    parts.push(`# AGENTS.md (aturan proyek, wajib diikuti)\n${agents.trim()}`);
  }
  return parts.join("\n\n");
}

function textOf(msg) {
  const c = msg?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    return c
      .map((p) => (p?.type === "text" ? p.text : p?.type === "image_url" ? "[gambar]" : ""))
      .filter(Boolean)
      .join(" ");
  }
  return "";
}

function fallbackSummary(history) {
  const lines = history
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => `${m.role}: ${textOf(m).replace(/\s+/g, " ").trim()}`)
    .filter((l) => l.length > 12);
  const picked = lines.slice(-12).join("\n");
  return (picked || "(riwayat lama tidak bisa diringkas)").slice(0, SUMMARY_MAX_CHARS);
}

/** Ringkas riwayat lama jadi satu blok teks (pakai LLM, fallback lokal kalau gagal). */
async function summarizeHistory(history, cfg, signal) {
  const transcript = history
    .filter((m) => m.role !== "system")
    .map((m) => `${m.role}: ${textOf(m).replace(/\s+/g, " ").trim()}`)
    .filter((l) => l.length > 6)
    .join("\n")
    .slice(-24000);
  try {
    const res = await chatCompletion({
      messages: [
        {
          role: "system",
          content:
            "Ringkas riwayat percakapan coding agent berikut jadi catatan padat (maks 15 baris): " +
            "tujuan user, keputusan, file yang diubah, hasil uji, dan sisa pekerjaan. Tanpa basa-basi.",
        },
        { role: "user", content: transcript },
      ],
      cfg,
      signal,
    });
    const text = String(res?.message?.content || "").trim();
    if (text) return text.slice(0, SUMMARY_MAX_CHARS);
  } catch {
    /* fallback lokal di bawah */
  }
  return fallbackSummary(history);
}

export async function runAgent({ prompt, cfg, history = [], todos = [], onEvent = () => {}, approve, maxSteps, signal } = {}) {
  const steps = Math.max(1, Number(maxSteps) || cfg.maxSteps || 24);
  const systemPrompt = await buildSystemPrompt(cfg.workdir, cfg);

  // Ringkasan konteks otomatis: riwayat > N pesan diringkas jadi 1 pesan summary (ikut tersimpan di sesi).
  const threshold = Math.max(2, Number(cfg.summaryThreshold) || 40);
  let workHistory = history;
  let summary = "";
  let summarySourceMessages = 0;
  if (history.length > threshold) {
    summarySourceMessages = history.length;
    summary = await summarizeHistory(history, cfg, signal);
    workHistory = [{ role: "user", content: `${SUMMARY_PREFIX}\n${summary}` }];
    onEvent({ type: "summary", messages: history.length, threshold });
  }

  const messages = [{ role: "system", content: systemPrompt }, ...workHistory, { role: "user", content: prompt }];
  const todoStore = {
    items: (Array.isArray(todos) ? todos : [])
      .filter((t) => t && typeof t === "object")
      .map((t, i) => ({ id: Number(t.id) || i + 1, text: String(t.text || "").slice(0, 500), done: Boolean(t.done) })),
  };
  const toolLog = [];
  let usage = { prompt: 0, completion: 0, total: 0 };
  let finalText = "";
  const onDelta = (delta) => onEvent({ type: "delta", text: delta });
  const onThought = (delta) => onEvent({ type: "thought", text: delta, step: currentStep });
  let currentStep = 1;
  const baseResult = () => ({
    summary,
    summarySourceMessages,
    todos: todoStore.items,
  });

  for (let step = 1; step <= steps; step += 1) {
    currentStep = step;
    let res;
    try {
      res = await chatCompletion({ messages, tools: TOOLS, cfg, onDelta, onThought, signal });
    } catch (err) {
      if (err?.name === "AbortError") {
        onEvent({ type: "abort" });
        return { text: "(dibatalkan)", steps: step, usage, messages, toolLog, aborted: true, ...baseResult() };
      }
      throw err;
    }
    if (res.usage) {
      usage.prompt += res.usage.prompt;
      usage.completion += res.usage.completion;
      usage.total += res.usage.total;
    }
    const msg = res.message;
    if (msg.reasoning) onEvent({ type: "thought_done", text: msg.reasoning, step });
    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (typeof msg.content === "string" && msg.content) onEvent({ type: "assistant", text: msg.content, step });

    if (!calls.length) {
      finalText = typeof msg.content === "string" ? msg.content : "";
      messages.push({ role: "assistant", content: finalText });
      onEvent({ type: "final", text: finalText, step, usage });
      return { text: finalText, steps: step, usage, messages, toolLog, ...baseResult() };
    }

    messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });

    // 1) Kumpulkan semua panggilan + minta izin berurutan (approve callback tetap dihormati).
    const pending = [];
    for (const call of calls) {
      const name = call.function?.name || "";
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = {};
      }
      onEvent({ type: "tool", name, args, step });
      let allowed = true;
      if (typeof approve === "function") {
        try {
          allowed = await approve({ name, args, step });
        } catch {
          allowed = false;
        }
      }
      pending.push({ call, name, args, allowed });
    }

    // 2) Jalankan tool yang saling lepas secara paralel; urutan hasil tetap sesuai tool_call_id.
    const outputs = await Promise.all(
      pending.map(async (p) => {
        if (!p.allowed) {
          return { text: "error: tool ditolak user (mode ask). Jangan ulangi tool yang sama tanpa perubahan.", images: [] };
        }
        const images = [];
        const text = String(
          await execTool(p.name, p.args, {
            workdir: cfg.workdir,
            allowBash: cfg.allowBash,
            timeoutMs: cfg.timeoutMs,
            todoStore,
            cfg,
            vision: cfg.vision !== false,
            imageSink: images,
            skillDir: cfg.skillDir,
            memoryDir: cfg.memoryDir,
          })
        );
        return { text, images };
      })
    );

    // 3) Catat hasil + susun pesan tool sesuai urutan panggilan asli.
    for (let i = 0; i < pending.length; i += 1) {
      const { call, name, args, allowed } = pending[i];
      const { text: output, images } = outputs[i];
      toolLog.push({ step, name, args, output: output.slice(0, 2000), allowed });
      onEvent({ type: "tool_result", name, output: output.slice(0, 600), step, allowed });
      messages.push({ role: "tool", tool_call_id: call.id || `call_${step}_${i}`, content: output });
      for (const img of images) {
        // Gambar dikirim sebagai pesan user berisi image_url base64 (didukung model vision).
        messages.push({
          role: "user",
          content: [
            { type: "text", text: `Gambar dari read_image (${img.path}, ${img.mime}, ${img.bytes} byte):` },
            { type: "image_url", image_url: { url: img.dataUrl } },
          ],
        });
      }
    }
  }

  const fallback = "(batas langkah habis sebelum jawaban final)";
  onEvent({ type: "final", text: fallback, step: steps, usage });
  return { text: fallback, steps, usage, messages, toolLog, ...baseResult() };
}
