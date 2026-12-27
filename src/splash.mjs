/**
 * Loading screen vkagent-cli — tampil sebentar saat CLI dibuka (TTY), lalu masuk TUI.
 * Semua gambar ditulis ke alternate screen supaya tidak mengotori scrollback.
 */
import { C, paint, visWidth, padRight } from "./theme.mjs";
import { installTermGuard } from "./termguard.mjs";
import { createScreen, screenMode } from "./screen.mjs";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const LOGO = [
  "██╗   ██╗██╗  ██╗ █████╗  ██████╗ ███████╗███╗   ██╗████████╗",
  "██║   ██║██║ ██╔╝██╔══██╗██╔════╝ ██╔════╝████╗  ██║╚══██╔══╝",
  "██║   ██║█████╔╝ ███████║██║  ███╗█████╗  ██╔██╗ ██║   ██║   ",
  "╚██╗ ██╔╝██╔═██╗ ██╔══██║██║   ██║██╔══╝  ██║╚██╗██║   ██║   ",
  " ╚████╔╝ ██║  ██╗██║  ██║╚██████╔╝███████╗██║ ╚████║   ██║   ",
  "  ╚═══╝  ╚═╝  ╚═╝╚═╝  ╚═╝ ╚═════╝ ╚══════╝╚═╝  ╚═══╝   ╚═╝   ",
];

/** Gradasi indigo -> ungu muda per baris logo. */
function gradient(line, rowIndex, rows) {
  const t = rows <= 1 ? 0 : rowIndex / (rows - 1);
  const from = [99, 102, 241];
  const to = [196, 181, 253];
  let out = "";
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === " ") {
      out += " ";
      continue;
    }
    const k = (i / Math.max(1, line.length - 1)) * 0.7 + t * 0.3;
    const r = Math.round(from[0] + (to[0] - from[0]) * k);
    const g = Math.round(from[1] + (to[1] - from[1]) * k);
    const b = Math.round(from[2] + (to[2] - from[2]) * k);
    out += `\x1b[38;2;${r};${g};${b}m${ch}`;
  }
  return out + "\x1b[0m";
}

export function splashEnabled({ flags = {}, tty = process.stdout.isTTY } = {}) {
  if (!tty) return false;
  if (process.env.VKAGENT_CLI_NO_SPLASH === "1") return false;
  if (process.env.VKAGENT_CLI_PLAIN === "1") return false;
  if (process.env.TERM === "dumb") return false;
  if (flags["no-splash"] === true || flags.quiet === true || flags.json === true) return false;
  const ms = Number(process.env.VKAGENT_CLI_SPLASH_MS);
  if (Number.isFinite(ms) && ms <= 0) return false;
  return true;
}

/**
 * Susun satu frame penuh loading screen (dipakai juga oleh test tanpa TTY).
 * @returns {string[]} baris-baris frame setinggi `rows`
 */
export function buildSplashFrame({ cols = 80, rows = 24, tick = 0, steps = [], version = "", subtitle = "", footer = "" } = {}) {
  const width = Math.max(40, cols);
  const height = Math.max(12, rows);
  const lines = [];
  const showLogo = width >= 74 && height >= 20;
  const spinner = SPINNER[tick % SPINNER.length];

  const blankTop = Math.max(1, Math.floor((height - (showLogo ? 26 : 12)) / 2));
  for (let i = 0; i < blankTop; i += 1) lines.push("");

  if (showLogo) {
    lines.push("");
    const logoBlock = LOGO.map((row, i) => gradient(row, i, LOGO.length));
    logoBlock.push(paint("V K A G E N T - C L I", C.accent, { bold: true }));
    lines.push(...centerBlock(logoBlock, width));
    lines.push("");
    if (version) lines.push(...centerBlock([paint(`${version}  ·  coding agent terminal`, C.dim)], width));
    lines.push("");
    lines.push(...centerBlock([paint("─".repeat(Math.min(52, width - 12)), C.accent)], width));
    lines.push("");
  } else {
    lines.push(...centerBlock([paint("vkagent-cli", C.accent, { bold: true })], width));
    if (version) lines.push(...centerBlock([paint(version, C.dim)], width));
    lines.push("");
  }

  const barWidth = Math.min(34, Math.max(16, width - 28));
  const done = steps.filter((s) => s.done).length;
  const ratio = steps.length ? done / steps.length : 1;
  const filled = Math.round(barWidth * ratio);
  const bar =
    paint("━".repeat(filled), C.accent) +
    paint("━".repeat(Math.max(0, barWidth - filled)), C.faint);

  const labelW = Math.min(30, Math.max(16, ...steps.map((s) => visWidth(s.label))));
  const stepBlock = steps.map((step) => {
    const label = padRight(step.label, labelW);
    const mark = step.done ? paint("✓", C.ok, { bold: true }) : paint(spinner, C.accentSoft);
    const detail = step.detail ? "  " + paint(String(step.detail), C.faint) : "";
    return `${mark} ${paint(label, step.done ? C.text : C.dim)}${detail}`;
  });
  lines.push(...centerBlock(stepBlock, width));
  lines.push("");
  lines.push(...centerBlock([bar], width));
  lines.push("");

  const active = steps.find((s) => !s.done);
  const statusText = active ? `${active.label}${active.detail ? " · " + active.detail : ""}…` : subtitle || "membuka terminal…";
  lines.push(...centerBlock([paint(statusText, C.dim, { italic: true })], width));

  while (lines.length < height - 2) lines.push("");
  lines.push("");
  lines.push(...centerBlock([paint(footer || "Ctrl+C batal  ·  --no-splash buat langsung masuk", C.faint)], width));

  return lines.slice(0, height).map((l) => padRight(l, width));
}

/** Ratakan blok teks ke tengah berdasarkan baris terlebar (bukan per baris). */
function centerBlock(rows, width) {
  const widest = Math.max(...rows.map((r) => visWidth(r)));
  const pad = " ".repeat(Math.max(0, Math.floor((width - widest) / 2)));
  return rows.map((r) => pad + r);
}

/**
 * Jalankan loading screen beranimasi lalu bersihkan layar sebelum TUI tampil.
 * @returns {Promise<void>}
 */
export async function runSplash({ steps = [], version = "", subtitle = "", footer = "", minMs = 900 } = {}) {
  const out = process.stdout;
  const cols = out.columns || 80;
  const rows = out.rows || 24;
  const total = Number(process.env.VKAGENT_CLI_SPLASH_MS) || minMs;
  const state = steps.map((s) => ({ ...s, done: false }));

  const screen = createScreen(out, screenMode());
  const draw = (tick) => {
    const frame = buildSplashFrame({ cols, rows, tick, steps: state, version, subtitle, footer });
    screen.draw(frame);
  };

  screen.start(); // mode inline: layar utama + kursor disembunyikan (tanpa alternate screen)
  const disposeGuard = installTermGuard(out);
  try {
    draw(0);

    const perStep = Math.max(60, Math.floor(total / Math.max(1, state.length + 1)));
    let tick = 0;
    for (let i = 0; i < state.length; i += 1) {
      const until = Date.now() + perStep;
      while (Date.now() < until) {
        tick += 1;
        draw(tick);
        await new Promise((r) => setTimeout(r, 55));
      }
      state[i].done = true;
      draw(tick);
    }
    const rest = Math.max(90, Math.floor(perStep / 2));
    const until = Date.now() + rest;
    while (Date.now() < until) {
      tick += 1;
      draw(tick);
      await new Promise((r) => setTimeout(r, 55));
    }
  } finally {
    // Loading screen dihapus dari layar utama; TUI lalu menggambar di posisi yang sama.
    // Tidak ada alternate screen sama sekali, jadi tidak ada buffer yang bisa hilang.
    screen.clear();
    screen.stop();
    disposeGuard();
  }
}
