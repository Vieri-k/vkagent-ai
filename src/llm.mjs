/**
 * Klien chat/completions OpenAI-compatible untuk agen CLI.
 * Mendukung balasan JSON biasa, SSE utuh, dan stream SSE bertahap (onDelta).
 */

function normalizeUsage(raw) {
  if (!raw || typeof raw !== "object") return null;
  const prompt = Number(raw.prompt_tokens ?? raw.input_tokens ?? 0) || 0;
  const completion = Number(raw.completion_tokens ?? raw.output_tokens ?? 0) || 0;
  const total = Number(raw.total_tokens ?? prompt + completion) || prompt + completion;
  if (!prompt && !completion && !total) return null;
  return { prompt, completion, total };
}

function emptyMessage() {
  return { role: "assistant", content: "", tool_calls: [] };
}

function applyChunk(msg, chunk) {
  const choice = chunk.choices?.[0];
  if (!choice) return null;
  const delta = choice.delta || choice.message || {};
  let textDelta = "";
  let thoughtDelta = "";
  if (delta.role) msg.role = delta.role;
  // model reasoning (DeepSeek reasoning_content / OpenRouter reasoning) -> blok Thought di TUI
  const reasoning = delta.reasoning_content ?? delta.reasoning;
  if (typeof reasoning === "string" && reasoning) {
    msg.reasoning = (msg.reasoning || "") + reasoning;
    thoughtDelta = reasoning;
  }
  if (typeof delta.content === "string" && delta.content) {
    msg.content += delta.content;
    textDelta = delta.content;
  }
  const calls = Array.isArray(delta.tool_calls) ? delta.tool_calls : [];
  for (const call of calls) {
    const index = Number.isInteger(call.index) ? call.index : msg.tool_calls.length;
    const slot = msg.tool_calls[index] || { id: "", type: "function", function: { name: "", arguments: "" } };
    if (call.id) slot.id = call.id;
    if (call.type) slot.type = call.type;
    if (call.function?.name) slot.function.name += slot.function.name ? "" : call.function.name;
    if (call.function?.arguments) slot.function.arguments += call.function.arguments;
    msg.tool_calls[index] = slot;
  }
  return { text: textDelta, thought: thoughtDelta };
}

function parseSseText(text, onDelta, onThought) {
  const msg = emptyMessage();
  let usage = null;
  let seen = 0;
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const payload = trimmed.startsWith("data:") ? trimmed.slice(5).trim() : trimmed;
    if (!payload || payload === "[DONE]" || !payload.startsWith("{")) continue;
    let chunk;
    try {
      chunk = JSON.parse(payload);
    } catch {
      continue;
    }
    seen += 1;
    if (chunk.usage) usage = normalizeUsage(chunk.usage) || usage;
    const delta = applyChunk(msg, chunk);
    if (delta?.text && onDelta) onDelta(delta.text);
    if (delta?.thought && onThought) onThought(delta.thought);
  }
  if (!seen) return null;
  return { message: finalizeMessage(msg), usage };
}

function finalizeMessage(msg) {
  const clean = { role: msg.role || "assistant", content: msg.content || "" };
  const calls = (msg.tool_calls || []).filter(Boolean);
  if (calls.length) clean.tool_calls = calls;
  if (msg.reasoning) clean.reasoning = msg.reasoning;
  return clean;
}

export function endpointOf(cfg) {
  const base = String(cfg.baseUrl || "").replace(/\/+$/, "");
  return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
}

export async function chatCompletion({ messages, tools, toolChoice, temperature, maxTokens, cfg, onDelta, onThought, signal }) {
  if (!cfg?.baseUrl) throw new Error("Base URL AI belum diisi (jalankan: vkagent-cli init)");
  const headers = { "content-type": "application/json" };
  if (cfg.cred) headers.authorization = ["Bearer", cfg.cred].join(" ");

  const body = {
    model: cfg.model,
    messages,
    temperature: temperature ?? cfg.temperature,
    stream: Boolean(onDelta),
  };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = toolChoice || "auto";
  }
  if (typeof maxTokens === "number") body.max_tokens = maxTokens;

  const started = Date.now();
  const timeout = AbortSignal.timeout(cfg.timeoutMs);
  const composed = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let res;
  try {
    res = await fetch(endpointOf(cfg), { method: "POST", headers, body: JSON.stringify(body), signal: composed });
  } catch (err) {
    throw new Error(`Gagal menghubungi ${endpointOf(cfg)}: ${err.message}`);
  }

  const contentType = String(res.headers.get("content-type") || "");
  const isStream = contentType.includes("event-stream");

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status} dari endpoint AI: ${errText.slice(0, 300)}`);
  }

  if (isStream && res.body) {
    const msg = emptyMessage();
    let usage = null;
    const decoder = new TextDecoder();
    let buffer = "";
    let raw = "";
    for await (const chunk of res.body) {
      const piece = decoder.decode(chunk, { stream: true });
      raw += piece;
      buffer += piece;
      let cut;
      while ((cut = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, cut).trim();
        buffer = buffer.slice(cut + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]" || !payload.startsWith("{")) continue;
        let parsed;
        try {
          parsed = JSON.parse(payload);
        } catch {
          continue;
        }
        if (parsed.usage) usage = normalizeUsage(parsed.usage) || usage;
        const delta = applyChunk(msg, parsed);
        if (delta?.text && onDelta) onDelta(delta.text);
        if (delta?.thought && onThought) onThought(delta.thought);
      }
    }
    if (msg.content || msg.tool_calls.length) {
      return { message: finalizeMessage(msg), usage, latencyMs: Date.now() - started, model: cfg.model };
    }
    const fallback = parseSseText(raw, null, onThought);
    if (fallback?.message) return { message: fallback.message, usage: fallback.usage, latencyMs: Date.now() - started, model: cfg.model };
    throw new Error("Stream SSE selesai tanpa konten: " + raw.slice(0, 200));
  }

  const text = await res.text();
  const looksLikeSse = /^\s*data:\s*\{/.test(text);
  if (looksLikeSse) {
    const parsed = parseSseText(text, onDelta, onThought);
    if (parsed?.message) return { message: parsed.message, usage: parsed.usage, latencyMs: Date.now() - started, model: cfg.model };
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const hint = contentType.includes("text/html") ? " (endpoint mengembalikan HTML, cek Base URL harus .../v1)" : "";
    throw new Error(`Respons bukan JSON${hint}: ${text.slice(0, 200)}`);
  }
  const message = data.choices?.[0]?.message;
  if (!message) throw new Error(`Respons tanpa choices[0].message: ${text.slice(0, 200)}`);
  const reasoning = message.reasoning_content ?? message.reasoning;
  if (onThought && typeof reasoning === "string" && reasoning) onThought(reasoning);
  if (onDelta && typeof message.content === "string" && message.content) onDelta(message.content);
  return { message, usage: normalizeUsage(data.usage), latencyMs: Date.now() - started, model: data.model || cfg.model };
}
