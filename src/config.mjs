import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Kompatibilitas nama lama: env VKAGENT_CLI_* tetap dihormati.
for (const [key, val] of Object.entries(process.env)) {
  if (key.startsWith("VKAGENT_CLI_") && !process.env["VKAGENT_AI_" + key.slice(12)]) {
    process.env["VKAGENT_AI_" + key.slice(12)] = val;
  }
}

export const HOME_DIR = process.env.VKAGENT_AI_HOME || path.join(os.homedir(), ".vkagent-ai");
export const CONFIG_FILE = process.env.VKAGENT_AI_CONFIG || path.join(HOME_DIR, "config.json");
export const SESSION_DIR = path.join(HOME_DIR, "sessions");
export const SKILLS_DIR = path.join(HOME_DIR, "skills");
export const MEMORY_DIR = path.join(HOME_DIR, "memory");
export const LEGACY_HOME_DIR = path.join(os.homedir(), ".vkagent-cli");

/** Pindahkan config + sesi dari ~/.vkagent-cli ke ~/.vkagent-ai sekali saja. */
async function migrateLegacyHome() {
  if (process.env.VKAGENT_AI_HOME || process.env.VKAGENT_AI_CONFIG) return;
  try {
    await fs.access(CONFIG_FILE);
    return;
  } catch {}
  try {
    const raw = await fs.readFile(path.join(LEGACY_HOME_DIR, "config.json"), "utf8");
    await fs.mkdir(HOME_DIR, { recursive: true, mode: 0o700 });
    await fs.writeFile(CONFIG_FILE, raw, { encoding: "utf8", mode: 0o600 });
    await fs.cp(path.join(LEGACY_HOME_DIR, "sessions"), SESSION_DIR, { recursive: true }).catch(() => {});
  } catch {}
}

export const DEFAULTS = {
  // Tanpa endpoint default: wajib diisi pengguna (--base-url / VKAGENT_AI_BASE_URL / config set).
  baseUrl: "",
  // Situs login akun (device flow: /device?code=...). Default = situs dev vkagent-ai.
  // Untuk produksi (domain .id/.com) cukup timpa: --site <url> / VKAGENT_AI_SITE / config set siteUrl.
  siteUrl: "https://vkagent-ai.vieni.my.id",
  // Token akun hasil `vkagent-ai login` (vk_live_...). Wajib ada sebelum run/exec/repl/doctor.
  cliToken: "",
  cliTokenExpiresAt: "",
  account: "",
  cred: "",
  model: "op/gpt-6.3-astra",
  models: [],
  temperature: 0.5,
  maxSteps: 24,
  timeoutMs: 180000,
  workdir: process.cwd(),
  allowBash: true,
  policy: "auto",
  // true = versi baru langsung dipasang otomatis di latar belakang saat ketahuan.
  autoUpdate: false,
  // web_search (P0). Provider default: tavily. Tanpa searchApiKey tool nonaktif.
  searchProvider: "tavily",
  searchApiKey: "",
  // Override endpoint pencarian (opsional). Kosong = endpoint bawaan provider.
  searchEndpoint: "",
  // P1: read_image (kirim image_url base64 ke model vision). false = read_image nonaktif.
  vision: true,
  // P1: ringkasan konteks otomatis kalau riwayat sesi > N pesan (jadi 1 pesan summary).
  summaryThreshold: 40,
};

export const ENV_MAP = {
  baseUrl: "VKAGENT_AI_BASE_URL",
  cred: "VKAGENT_AI_CRED",
  model: "VKAGENT_AI_MODEL",
  workdir: "VKAGENT_AI_WORKDIR",
  siteUrl: "VKAGENT_AI_SITE",
  searchApiKey: "VKAGENT_AI_SEARCH_API_KEY",
  cliToken: "VKAGENT_AI_TOKEN",
};

// Token login tidak boleh pernah dicetak utuh ke layar/log.
export const SECRET_FIELDS = ["cred", "cliToken", "searchApiKey"];

export const FIELDS = Object.keys(DEFAULTS);

function str(v) {
  return String(v ?? "").trim();
}

export async function loadConfig() {
  let cfg = { ...DEFAULTS };
  await migrateLegacyHome();
  try {
    const raw = JSON.parse(await fs.readFile(CONFIG_FILE, "utf8"));
    cfg = { ...cfg, ...(raw || {}) };
  } catch {
    cfg = { ...cfg };
  }
  for (const [field, env] of Object.entries(ENV_MAP)) {
    if (process.env[env]) cfg[field] = process.env[env];
  }
  cfg.baseUrl = str(cfg.baseUrl).replace(/\/+$/, "");
  cfg.siteUrl = str(cfg.siteUrl).replace(/\/+$/, "");
  cfg.cliToken = str(cfg.cliToken);
  cfg.cred = str(cfg.cred);
  cfg.model = str(cfg.model);
  cfg.temperature = Number(cfg.temperature ?? 0.5);
  cfg.maxSteps = Math.max(1, Math.min(60, Number(cfg.maxSteps) || 24));
  cfg.timeoutMs = Math.max(10000, Number(cfg.timeoutMs) || 180000);
  cfg.allowBash = cfg.allowBash !== false;
  cfg.policy = cfg.policy === "ask" ? "ask" : "auto";
  cfg.autoUpdate = cfg.autoUpdate === true;
  cfg.searchProvider = str(cfg.searchProvider).toLowerCase() || "tavily";
  cfg.searchApiKey = str(cfg.searchApiKey);
  cfg.searchEndpoint = str(cfg.searchEndpoint).replace(/\/+$/, "");
  cfg.vision = !(cfg.vision === false || ["false", "0", "off"].includes(str(cfg.vision).toLowerCase()));
  cfg.summaryThreshold = Math.max(2, Math.min(400, Number(cfg.summaryThreshold) || 40));
  cfg.workdir = path.resolve(str(cfg.workdir) || process.cwd());
  cfg.models = (Array.isArray(cfg.models) ? cfg.models : [])
    .filter((m) => m && typeof m === "object")
    .map((m) => ({
      name: str(m.name) || str(m.model),
      baseUrl: str(m.baseUrl || cfg.baseUrl).replace(/\/+$/, ""),
      cred: str(m.cred || cfg.cred),
      model: str(m.model),
    }))
    .filter((m) => m.model);
  return cfg;
}

export async function saveConfig(patch) {
  const current = await loadConfig();
  const next = { ...current, ...patch };
  await fs.mkdir(path.dirname(CONFIG_FILE), { recursive: true });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  await fs.chmod(CONFIG_FILE, 0o600).catch(() => {});
  return next;
}

export function maskSecret(value) {
  const s = str(value);
  if (!s) return "(kosong)";
  if (s.length <= 8) return "*".repeat(s.length);
  return s.slice(0, 4) + "******" + s.slice(-4);
}

export function publicConfig(cfg) {
  return {
    baseUrl: cfg.baseUrl,
    siteUrl: cfg.siteUrl,
    loggedIn: Boolean(cfg.cliToken),
    cliToken: maskSecret(cfg.cliToken),
    cliTokenExpiresAt: cfg.cliTokenExpiresAt || "",
    account: cfg.account || "",
    cred: maskSecret(cfg.cred),
    model: cfg.model,
    models: (cfg.models || []).map((m) => m.model),
    temperature: cfg.temperature,
    maxSteps: cfg.maxSteps,
    timeoutMs: cfg.timeoutMs,
    workdir: cfg.workdir,
    allowBash: cfg.allowBash,
    policy: cfg.policy,
    autoUpdate: cfg.autoUpdate,
    searchProvider: cfg.searchProvider,
    searchConfigured: Boolean(cfg.searchApiKey),
    vision: cfg.vision,
    summaryThreshold: cfg.summaryThreshold,
    configFile: CONFIG_FILE,
  };
}

export function ready(cfg) {
  return Boolean(cfg.baseUrl && cfg.cred && cfg.model);
}

// Semua akses layanan vkagent wajib login akun dulu.
export function loggedIn(cfg) {
  return Boolean(cfg.cliToken);
}
