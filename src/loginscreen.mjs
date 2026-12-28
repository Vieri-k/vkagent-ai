/**
 * Layar login in-terminal vkagent-cli.
 *
 * Tampil di TTY setelah splash saat akun belum login: satu kotak rapi berisi
 * URL login + kode perangkat, status "menunggu login di browser..." dengan
 * spinner, lalu ditutup sendiri begitu login disetujui (poll otomatis).
 * Di non-TTY / --plain / TERM=dumb, pemanggil tetap memakai baris teks biasa.
 */
import { C, paint, padRight, visWidth, wrapPlain } from "./theme.mjs";
import { createScreen, screenMode } from "./screen.mjs";
import { installTermGuard } from "./termguard.mjs";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export function loginScreenEnabled({ flags = {}, tty = process.stdout.isTTY } = {}) {
  if (!tty) return false;
  if (process.env.VKAGENT_CLI_PLAIN === "1") return false;
  if (process.env.TERM === "dumb") return false;
  if (flags["no-login-screen"] === true || flags.quiet === true || flags.json === true) return false;
  return true;
}

/** Status akhir yang ditampilkan sebentar sebelum kotak dihapus. */
const FINAL_STATUS = {
  approved: { icon: "✓", color: C.ok, text: "login disetujui — menyimpan token" },
  cancelled: { icon: "✗", color: C.warn, text: "login dibatalkan" },
  denied: { icon: "✗", color: C.err, text: "login ditolak di browser" },
  expired: { icon: "✗", color: C.err, text: "kode login kedaluwarsa" },
  consumed: { icon: "✗", color: C.err, text: "kode login sudah dipakai" },
  invalid: { icon: "✗", color: C.err, text: "kode login tidak dikenal server" },
  error: { icon: "✗", color: C.err, text: "login gagal" },
};

function fmtRemaining(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

/**
 * Susun satu frame layar login (dipakai juga oleh test tanpa TTY).
 * @returns {string[]} baris-baris frame setinggi `rows`
 */
export function buildLoginFrame({
  cols = 80,
  rows = 24,
  tick = 0,
  verificationUrl = "",
  userCode = "",
  expiresIn = 600,
  elapsedSec = 0,
  status = "waiting",
  siteUrl = "",
} = {}) {
  const width = Math.max(40, cols);
  const height = Math.max(10, rows);
  const spinner = SPINNER[tick % SPINNER.length];

  const url = String(verificationUrl || "(URL login tidak tersedia)");
  const code = String(userCode || "-");
  const boxMax = Math.max(44, Math.min(width - 2, 96));
  const contentW = boxMax - 4; // "│ " + isi + " │"

  const content = [];
  content.push(paint("LOGIN AKUN VK AGENT", C.accentSoft, { bold: true }));
  content.push("");
  content.push(paint("Buka di browser:", C.dim));
  for (const chunk of wrapPlain(url, contentW)) content.push(paint(chunk, C.bright, { bold: true }));
  content.push("");
  content.push(paint("Kode perangkat:", C.dim));
  content.push(paint(code, C.ok, { bold: true }));
  content.push("");

  const final = FINAL_STATUS[status];
  if (final) {
    content.push(`${paint(final.icon, final.color, { bold: true })} ${paint(final.text, C.text)}`);
  } else {
    const remain = Number(expiresIn) - Number(elapsedSec);
    const remainTxt = Number.isFinite(remain) ? `  ·  sisa ${fmtRemaining(remain)}` : "";
    content.push(`${paint(spinner, C.accent)} ${paint("menunggu login di browser...", C.text)}${paint(remainTxt, C.faint)}`);
  }
  content.push(paint("Ctrl+C untuk batal", C.faint));

  const border = paint("─".repeat(boxMax - 2), C.faint);
  const lines = [];
  lines.push(paint("╭", C.faint) + border + paint("╮", C.faint));
  for (const row of content) {
    lines.push(paint("│", C.faint) + " " + padRight(row, contentW) + " " + paint("│", C.faint));
  }
  lines.push(paint("╰", C.faint) + border + paint("╯", C.faint));

  const hostLabel = String(siteUrl || "").replace(/^https?:\/\//, "");
  const below = hostLabel ? [paint(hostLabel, C.faint)] : [];

  const block = [...lines, ...below];
  const blankTop = Math.max(1, Math.floor((height - block.length) / 2));
  const frame = [];
  for (let i = 0; i < blankTop; i += 1) frame.push("");
  frame.push(...block);
  while (frame.length < height) frame.push("");
  return frame.slice(0, height).map((l) => padRight(l, width));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Tampilkan layar login beranimasi dan poll otomatis (dipanggil setelah kode dibuat server).
 * @param {{verificationUrl:string, userCode:string, expiresIn?:number, siteUrl?:string, now?:()=>number}} opts
 */
export function startLoginView({ verificationUrl, userCode, expiresIn = 600, siteUrl = "", now = () => Date.now(), out = process.stdout } = {}) {
  const screen = createScreen(out, screenMode());
  const disposeGuard = installTermGuard(out);
  const startedAt = now();
  let tick = 0;
  let status = "waiting";
  let timer = null;
  let closed = false;

  const draw = () => {
    const cols = out.columns || 80;
    const rows = out.rows || 24;
    const elapsedSec = Math.floor((now() - startedAt) / 1000);
    screen.draw(
      buildLoginFrame({ cols, rows, tick, verificationUrl, userCode, expiresIn, elapsedSec, status, siteUrl })
    );
  };

  screen.start();
  draw();
  timer = setInterval(() => {
    tick += 1;
    draw();
  }, 80);

  const clear = () => {
    if (closed) return;
    closed = true;
    if (timer) clearInterval(timer);
    timer = null;
    screen.clear();
    screen.stop();
    disposeGuard();
  };

  const finish = async (finalStatus = "approved", holdMs = 320) => {
    if (closed) return;
    status = finalStatus;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    tick += 1;
    draw();
    await sleep(holdMs);
    clear();
  };

  return {
    /** Sinkron — aman dipanggil dari handler SIGINT sebelum process.exit. */
    cancel() {
      status = "cancelled";
      tick += 1;
      try {
        draw();
      } catch {
        /* terminal sudah tidak bisa ditulis */
      }
      clear();
    },
    finish,
    clear,
    get status() {
      return status;
    },
    isOpen() {
      return !closed;
    },
  };
}
