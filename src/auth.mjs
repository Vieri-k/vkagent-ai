/**
 * Login akun untuk vkagent-ai — device authorization grant (pola `gh auth login`).
 * Alur: POST /api/device/start -> user setujui di browser -> POST /api/device/poll -> token vk_live_...
 */
import { CLI_VERSION, OUTDATED_CODE, outdatedMessage } from "./version.mjs";

const DEFAULT_INTERVAL_MS = 2000;
const MAX_POLL_FAILURES = 5;

function siteBase(siteUrl) {
  return String(siteUrl || "").trim().replace(/\/+$/, "");
}

async function requestJson(url, { method = "GET", token, body, timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: {
        accept: "application/json",
        // Versi CLI ikut dikirim: server menolak daftar model kalau CLI belum di-update.
        "x-vkagent-version": CLI_VERSION,
        ...(body ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    return { status: res.status, data };
  } catch (err) {
    if (err && err.name === "AbortError") throw new Error("Server tidak menjawab (timeout). Cek koneksi lalu coba lagi.");
    throw new Error(`Tidak bisa menghubungi ${url}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMe({ siteUrl, token }) {
  const base = siteBase(siteUrl);
  if (!base) throw new Error("siteUrl kosong");
  const { status, data } = await requestJson(`${base}/api/auth/me`, { token });
  if (status === 401 || status === 403) return { ok: false, reason: data.error || "Token tidak valid" };
  if (!data || data.ok !== true) return { ok: false, reason: data.error || `HTTP ${status}` };
  return { ok: true, user: data.user, auth: data.auth || {} };
}

/**
 * Ambil pengaturan model vkagent-ai dari situs akun (panel Configuration > Model).
 * Dipanggil otomatis setelah login supaya baseUrl + daftar model langsung terisi.
 */
export async function fetchCliConfig({ siteUrl, token, timeoutMs = 10000 }) {
  const base = siteBase(siteUrl);
  if (!base) return { ok: false, error: "siteUrl kosong" };
  let status = 0;
  let data = {};
  try {
    ({ status, data } = await requestJson(`${base}/api/cli/config`, { token, timeoutMs }));
  } catch (err) {
    return { ok: false, error: err.message };
  }
  if (status === 401 || status === 403) return { ok: false, error: data.error || "Token tidak valid" };
  // 426 Upgrade Required: versi CLI di bawah rilis terbaru di web -> model tidak boleh diakses.
  if (status === 426 || (data && data.code === OUTDATED_CODE)) {
    return {
      ok: false,
      code: OUTDATED_CODE,
      minVersion: String(data.minVersion || ""),
      updateCommand: String(data.updateCommand || ""),
      error: data.error || outdatedMessage({ min: data.minVersion, updateCommand: data.updateCommand }),
    };
  }
  if (!data || data.ok !== true) return { ok: false, error: data.error || `HTTP ${status}` };
  return {
    ok: true,
    baseUrl: String(data.baseUrl || ""),
    cred: String(data.cred || ""),
    model: String(data.model || ""),
    models: Array.isArray(data.models) ? data.models : [],
    temperature: data.temperature,
    maxSteps: data.maxSteps,
    timeoutMs: data.timeoutMs,
  };
}

/**
 * Cek apakah token akun masih diterima server. Sesi di perangkat bisa dicabut dari halaman
 * web (Perangkat/CLI yang login) kapan saja, jadi token lokal tidak cukup dipercaya.
 * Hasil: { ok: true, user } | { ok: true, offline: true, error } | { ok: false, revoked: true, reason }.
 * Server tak terjangkau dianggap offline (CLI tetap jalan dengan token lokal);
 * penolakan 401/403 dianggap dicabut sehingga pengguna wajib login ulang.
 */
export async function checkSession({ siteUrl, token, timeoutMs = 8000 } = {}) {
  const base = siteBase(siteUrl);
  if (!base || !token) return { ok: false, revoked: true, reason: "belum login" };
  let status = 0;
  let data = {};
  try {
    ({ status, data } = await requestJson(`${base}/api/auth/me`, { token, timeoutMs }));
  } catch (err) {
    return { ok: true, offline: true, error: err.message };
  }
  if (status === 401 || status === 403) {
    // Perangkat yang dihapus dari daftar token juga berakhir di sini: server tidak lagi
    // mengenali tokennya. Pesan server "Belum login" kita ganti jadi keterangan yang jelas.
    const raw = String(data.error || "");
    const reason = /belum login/i.test(raw) || !raw ? "sesi tidak ditemukan atau sudah dicabut di web" : raw;
    return { ok: false, revoked: true, reason, code: "session_not_found" };
  }
  if (data && data.ok === true) return { ok: true, user: data.user, auth: data.auth || {} };
  if (status >= 500) return { ok: true, offline: true, error: data.error || `HTTP ${status}` };
  return { ok: false, revoked: true, reason: data.error || `HTTP ${status}` };
}

export async function revokeToken({ siteUrl, token }) {
  const base = siteBase(siteUrl);
  if (!base || !token) return { ok: false, reason: "tidak ada token" };
  const { status, data } = await requestJson(`${base}/api/auth/logout`, { method: "POST", token, body: {} });
  return { ok: status === 200 && data.ok === true, status };
}

/**
 * Jalankan device flow sampai disetujui / ditolak / kedaluwarsa / dibatalkan.
 * onPrompt({ verificationUrl, userCode, expiresIn }) dipanggil sekali setelah kode dibuat.
 */
export async function deviceLogin({ siteUrl, label, deviceName, intervalMs = DEFAULT_INTERVAL_MS, onPrompt, signal } = {}) {
  const base = siteBase(siteUrl);
  if (!base) throw new Error("siteUrl belum diatur. Pakai --site <url-situs-akun> atau VKAGENT_AI_SITE.");

  const start = await requestJson(`${base}/api/device/start`, { method: "POST", body: { deviceName: deviceName || "vkagent-ai" } });
  if (start.status !== 200 || start.data.ok !== true) {
    throw new Error(start.data.error || `Gagal memulai login (HTTP ${start.status})`);
  }
  const { deviceCode, userCode, verificationUrl, expiresIn, interval } = start.data;
  if (onPrompt) onPrompt({ verificationUrl, userCode, expiresIn });

  const waitMs = Math.max(500, Number(intervalMs) || (Number(interval) || 2) * 1000);
  const deadline = Date.now() + (Number(expiresIn) || 600) * 1000;
  let netFailures = 0;

  while (true) {
    if (signal && signal.aborted) return { status: "cancelled" };
    if (Date.now() > deadline) return { status: "expired" };

    await new Promise((resolve) => setTimeout(resolve, waitMs));
    if (signal && signal.aborted) return { status: "cancelled" };

    let poll;
    try {
      poll = await requestJson(`${base}/api/device/poll`, { method: "POST", body: { deviceCode } });
      netFailures = 0;
    } catch (err) {
      netFailures += 1;
      if (netFailures >= MAX_POLL_FAILURES) throw err;
      continue;
    }
    const d = poll.data || {};
    if (poll.status === 404) return { status: "invalid", error: d.error || "Kode tidak dikenal" };
    if (d.status === "pending") continue;
    if (d.status === "approved" && d.token) {
      return {
        status: "approved",
        token: d.token,
        label: d.label || deviceName || "vkagent-ai",
        expiresAt: d.expiresAt || "",
        account: d.account || null,
      };
    }
    if (d.status === "denied") return { status: "denied" };
    if (d.status === "expired") return { status: "expired" };
    if (d.status === "consumed") return { status: "consumed" };
    if (d.status === "slow_down") {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }
    return { status: d.status || "error", error: d.error || "Respons poll tidak dikenal" };
  }
}
