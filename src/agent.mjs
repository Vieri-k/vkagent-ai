import { chatCompletion } from "./llm.mjs";
import { TOOLS, execTool } from "./tools.mjs";

export const SYSTEM_PROMPT = [
  "Kamu VK Agent CLI, coding agent di terminal yang bekerja langsung di direktori proyek user.",
  "Tool yang tersedia: bash, read_file, write_file, edit_file, grep, list_dir.",
  "Cara kerja: baca dulu file yang relevan sebelum mengubah, gunakan edit_file untuk perubahan kecil, write_file hanya untuk file baru atau tulis ulang total.",
  "Setelah mengubah kode, jalankan test/pemeriksaan terkait lewat bash untuk memastikan tidak rusak.",
  "Aturan: jangan pakai sudo, jangan ubah konfigurasi sistem, jangan pernah menampilkan isi file kredensial.",
  "Jawab ringkas dalam bahasa user. Kalau tugas selesai, akhiri dengan ringkasan maksimal 5 baris dan sebut file yang diubah.",
].join("\n");

export async function runAgent({ prompt, cfg, history = [], onEvent = () => {}, approve, maxSteps, signal } = {}) {
  const steps = Math.max(1, Number(maxSteps) || cfg.maxSteps || 24);
  const messages = [{ role: "system", content: SYSTEM_PROMPT }, ...history, { role: "user", content: prompt }];
  const toolLog = [];
  let usage = { prompt: 0, completion: 0, total: 0 };
  let finalText = "";
  const onDelta = (delta) => onEvent({ type: "delta", text: delta });
  const onThought = (delta) => onEvent({ type: "thought", text: delta, step: currentStep });
  let currentStep = 1;

  for (let step = 1; step <= steps; step += 1) {
    currentStep = step;
    let res;
    try {
      res = await chatCompletion({ messages, tools: TOOLS, cfg, onDelta, onThought, signal });
    } catch (err) {
      if (err?.name === "AbortError") {
        onEvent({ type: "abort" });
        return { text: "(dibatalkan)", steps: step, usage, messages, toolLog, aborted: true };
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
      return { text: finalText, steps: step, usage, messages, toolLog };
    }

    messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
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
      let output;
      if (!allowed) {
        output = "error: tool ditolak user (mode ask). Jangan ulangi tool yang sama tanpa perubahan.";
      } else {
        output = await execTool(name, args, { workdir: cfg.workdir, allowBash: cfg.allowBash, timeoutMs: cfg.timeoutMs });
      }
      toolLog.push({ step, name, args, output: String(output).slice(0, 2000), allowed });
      onEvent({ type: "tool_result", name, output: String(output).slice(0, 600), step, allowed });
      messages.push({ role: "tool", tool_call_id: call.id || `call_${step}`, content: String(output) });
    }
  }

  const fallback = "(batas langkah habis sebelum jawaban final)";
  onEvent({ type: "final", text: fallback, step: steps, usage });
  return { text: fallback, steps, usage, messages, toolLog };
}
