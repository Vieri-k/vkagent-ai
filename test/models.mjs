/**
 * Uji sinkronisasi daftar model aktif dari web ke `/model` di REPL:
 *   config masih menyimpan 3 model lama -> `/model` harus menampilkan yang aktif di web (1).
 * Jalankan: node test/models.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "vkagent-ai-models-"));
process.env.VKAGENT_AI_HOME = tmp;
process.env.VKAGENT_AI_CONFIG = path.join(tmp, "config.json");

let activeModels = [
  { name: "op/gpt-6-luna", baseUrl: "https://gw.contoh/v1", cred: "sk_aktif", model: "op/gpt-6-luna" },
];
let configStatus = 200;
let outdated = false;
let seenVersionHeader = "";

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8") || "{}"));
  });
}

const site = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const json = (status, obj) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  await readBody(req);
  if (req.method === "GET" && url.pathname === "/api/cli/config") {
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    seenVersionHeader = String(req.headers["x-vkagent-version"] || "");
    if (token !== "vk_live_uji") return json(401, { ok: false, error: "Token CLI tidak valid" });
    if (outdated) {
      return json(426, {
        ok: false,
        code: "cli_outdated",
        error:
          "Update available — please update vkagent-cli on your device (installed v1.5.0, latest v1.7.0). Run: vkagent-ai update",
        minVersion: "1.7.0",
        updateCommand: "vkagent-ai update",
      });
    }
    if (configStatus !== 200) return json(configStatus, { ok: false, error: "panel model kosong" });
    return json(200, {
      ok: true,
      baseUrl: activeModels[0].baseUrl,
      cred: activeModels[0].cred,
      model: activeModels[0].model,
      models: activeModels,
      temperature: 0.5,
      maxSteps: 24,
      timeoutMs: 180000,
    });
  }
  if (req.method === "GET" && url.pathname === "/api/auth/me") {
    return json(200, { ok: true, user: { id: 7, username: "tirta", displayName: "Tirta" } });
  }
  return json(404, { ok: false, error: "tidak dikenal" });
});

await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
const port = site.address().port;
process.env.VKAGENT_AI_SITE = `http://127.0.0.1:${port}`;

const stale = [
  { name: "de/deepseek-v4-flash-vision-exp", baseUrl: "https://gw.contoh/v1", cred: "sk_lama", model: "de/deepseek-v4-flash-vision-exp" },
  { name: "op/gpt-6.1-terra", baseUrl: "https://gw.contoh/v1", cred: "sk_lama", model: "op/gpt-6.1-terra" },
  { name: "op/gpt-6.2-sol", baseUrl: "https://gw.contoh/v1", cred: "sk_lama", model: "op/gpt-6.2-sol" },
];
await fs.writeFile(
  process.env.VKAGENT_AI_CONFIG,
  JSON.stringify(
    {
      siteUrl: `http://127.0.0.1:${port}`,
      cliToken: "vk_live_uji",
      baseUrl: "https://gw.contoh/v1",
      cred: "sk_lama",
      model: "de/deepseek-v4-flash-vision-exp",
      models: stale,
    },
    null,
    2
  ),
  { encoding: "utf8", mode: 0o600 }
);

const { loadConfig } = await import("../src/config.mjs");
const { refreshActiveModels } = await import("../src/repl.mjs");

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("ok   " + name);
  } catch (err) {
    console.error("FAIL " + name + "\n     " + err.message);
    process.exitCode = 1;
  }
}

await check("config lama berisi 3 model (cache)", async () => {
  const cfg = await loadConfig();
  assert.equal(cfg.models.length, 3);
});

await check("sinkron web: model non-aktif hilang, model aktif terpilih", async () => {
  const cfg = await loadConfig();
  const res = await refreshActiveModels(cfg);
  assert.equal(res.ok, true);
  assert.equal(res.count, 1);
  assert.equal(cfg.models.length, 1);
  assert.equal(cfg.model, "op/gpt-6-luna");
  assert.equal(cfg.cred, "sk_aktif");
});

await check("hasil sinkron tersimpan ke config.json", async () => {
  const raw = JSON.parse(await fs.readFile(process.env.VKAGENT_AI_CONFIG, "utf8"));
  assert.deepEqual(
    raw.models.map((m) => m.model),
    ["op/gpt-6-luna"]
  );
  assert.equal(raw.model, "op/gpt-6-luna");
});

await check("web mengaktifkan 2 model lagi: /model ikut berubah", async () => {
  activeModels = [
    { name: "op/gpt-6.2-sol", baseUrl: "https://gw.contoh/v1", cred: "sk_aktif", model: "op/gpt-6.2-sol" },
    { name: "op/gpt-6.3-astra", baseUrl: "https://gw.contoh/v1", cred: "sk_aktif", model: "op/gpt-6.3-astra" },
  ];
  const cfg = await loadConfig();
  const res = await refreshActiveModels(cfg);
  assert.equal(res.ok, true);
  assert.equal(cfg.models.length, 2);
  assert.equal(cfg.model, "op/gpt-6.2-sol");
});

await check("pilihan model di CLI tidak dikembalikan ke model default web saat /model dibuka lagi", async () => {
  // Bug v1.7.0: `/model 2` menyimpan deepseek-v4.1-flash, lalu `/model` menarik ulang daftar
  // dan menimpa pilihan itu dengan model aktif web (op/gpt-6-luna). Pilihan lokal harus menang.
  activeModels = [
    { name: "op/gpt-6-luna", baseUrl: "https://gw.contoh/v1", cred: "sk_luna", model: "op/gpt-6-luna" },
    { name: "deepseek-v4.1-flash", baseUrl: "https://gw.contoh/v1", cred: "sk_deep", model: "deepseek-v4.1-flash" },
  ];
  const cfg = await loadConfig();
  cfg.model = "deepseek-v4.1-flash";
  cfg.cred = "sk_deep";
  const res = await refreshActiveModels(cfg);
  assert.equal(res.ok, true);
  assert.equal(res.count, 2);
  assert.equal(cfg.model, "deepseek-v4.1-flash");
  assert.equal(cfg.cred, "sk_deep");
  const raw = JSON.parse(await fs.readFile(process.env.VKAGENT_AI_CONFIG, "utf8"));
  assert.equal(raw.model, "deepseek-v4.1-flash");
});

await check("model pilihan lokal dinonaktifkan di web: CLI ikut model aktif web", async () => {
  activeModels = [
    { name: "op/gpt-6-luna", baseUrl: "https://gw.contoh/v1", cred: "sk_luna", model: "op/gpt-6-luna" },
  ];
  const cfg = await loadConfig();
  cfg.model = "deepseek-v4.1-flash";
  const res = await refreshActiveModels(cfg);
  assert.equal(res.ok, true);
  assert.equal(cfg.model, "op/gpt-6-luna");
  assert.equal(cfg.cred, "sk_luna");
});

await check("web error 404: gagal dilaporkan, daftar cache tidak dihapus", async () => {
  configStatus = 404;
  const cfg = await loadConfig();
  const before = cfg.models.map((m) => m.model);
  const res = await refreshActiveModels(cfg);
  assert.equal(res.ok, false);
  assert.match(res.error, /panel model kosong/);
  assert.deepEqual(
    cfg.models.map((m) => m.model),
    before
  );
});

await check("versi CLI dikirim di header x-vkagent-version", async () => {
  assert.match(seenVersionHeader, /^\d+\.\d+\.\d+$/);
});

await check("CLI ketinggalan versi (426): ditolak, pesan update, daftar cache tidak dihapus", async () => {
  outdated = true;
  const cfg = await loadConfig();
  const before = cfg.models.map((m) => m.model);
  const res = await refreshActiveModels(cfg);
  assert.equal(res.ok, false);
  assert.equal(res.code, "cli_outdated");
  assert.match(res.error, /please update vkagent-cli on your device/i);
  assert.deepEqual(
    cfg.models.map((m) => m.model),
    before
  );
  outdated = false;
});

await check("token dicabut (401): gagal dilaporkan", async () => {
  configStatus = 200;
  const cfg = await loadConfig();
  cfg.cliToken = "vk_live_salah";
  const res = await refreshActiveModels(cfg);
  assert.equal(res.ok, false);
  assert.match(res.error, /tidak valid/i);
});

site.close();
console.log(`\n${passed} uji model lulus`);
