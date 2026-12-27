/**
 * Tema warna + utilitas ukur lebar teks untuk TUI vkagent-cli.
 * Warna brand Vieni Corp: latar #0f172a, aksen indigo #6366f1, teks #f8fafc.
 * Kalau terminal tidak dukung truecolor, warna turun jadi bold/dim biasa.
 */

const COLORTERM = String(process.env.COLORTERM || "").toLowerCase();
const NO_COLOR = process.env.NO_COLOR === "1" || process.env.TERM === "dumb";

export const colorEnabled = Boolean(process.stdout.isTTY) && !NO_COLOR;
export const truecolor = colorEnabled && /(truecolor|24bit)/.test(COLORTERM);

function hexToRgb(hex) {
  const v = String(hex).replace("#", "");
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

function fgCode(hex) {
  const [r, g, b] = hexToRgb(hex);
  return `\x1b[38;2;${r};${g};${b}m`;
}

function bgCode(hex) {
  const [r, g, b] = hexToRgb(hex);
  return `\x1b[48;2;${r};${g};${b}m`;
}

const RESET = "\x1b[0m";

/** Bungkus teks dengan warna hex + atribut SGR tambahan (bold, dim, italic, underline). */
export function paint(text, hex, { bold = false, dim = false, italic = false } = {}) {
  const s = String(text ?? "");
  if (!colorEnabled) {
    const attrs = [bold ? "1" : "", dim ? "2" : "", italic ? "3" : ""].filter(Boolean).join(";");
    return attrs ? `\x1b[${attrs}m${s}${RESET}` : s;
  }
  const codes = truecolor ? fgCode(hex) : fg256(hex);
  const attrs = [bold ? "1" : "", dim ? "2" : "", italic ? "3" : ""].filter(Boolean).join(";");
  return `${codes}${attrs ? `\x1b[${attrs}m` : ""}${s}${RESET}`;
}

export function paintBg(text, bgHex) {
  const s = String(text ?? "");
  if (!colorEnabled) return s;
  return `${truecolor ? bgCode(bgHex) : bg256(bgHex)}${s}${RESET}`;
}

// Palet 256 warna: pendekatan cukup untuk terminal yang tidak punya truecolor.
function fg256(hex) {
  const [r, g, b] = hexToRgb(hex);
  return `\x1b[38;5;${nearest256(r, g, b)}m`;
}
function bg256(hex) {
  const [r, g, b] = hexToRgb(hex);
  return `\x1b[48;5;${nearest256(r, g, b)}m`;
}
function nearest256(r, g, b) {
  const cube = [0, 95, 135, 175, 215, 255];
  const q = (v) => cube.reduce((best, c) => (Math.abs(c - v) < Math.abs(best - v) ? c : best), 0);
  const idx = 16 + 36 * cube.indexOf(q(r)) + 6 * cube.indexOf(q(g)) + cube.indexOf(q(b));
  return idx;
}

export const C = {
  accent: "#6366f1",
  accentSoft: "#818cf8",
  text: "#e5e7eb",
  bright: "#f8fafc",
  dim: "#8b93a7",
  faint: "#5b6478",
  ok: "#4ade80",
  err: "#f87171",
  warn: "#fbbf24",
  panel: "#0f172a",
  user: "#c7d2fe",
};

export const ANSI = {
  reset: RESET,
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  italic: "\x1b[3m",
  inverse: "\x1b[7m",
  up: (n = 1) => `\x1b[${n}A`,
  down: (n = 1) => `\x1b[${n}B`,
  clearLine: "\x1b[2K",
  clearBelow: "\x1b[J",
};

// ---------- utilitas teks ----------

const ANSI_RE = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g;

export function stripAnsi(s) {
  return String(s ?? "").replace(ANSI_RE, "");
}

const WIDE_RE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/;

/** Lebar tampilan satu karakter (wide CJK dihitung 2). */
export function charWidth(ch) {
  return WIDE_RE.test(ch) ? 2 : 1;
}

export function visWidth(s) {
  let w = 0;
  for (const ch of stripAnsi(s)) w += charWidth(ch);
  return w;
}

/** Potong teks (yang sudah berwarna) supaya tidak melebihi lebar kolom. */
export function truncate(s, maxWidth) {
  const plain = stripAnsi(s);
  if (visWidth(plain) <= maxWidth) return s;
  const limit = Math.max(0, maxWidth - 1);
  let out = "";
  let w = 0;
  let seen = 0;
  for (const part of String(s).match(ANSI_RE) ? splitAnsi(s) : [{ t: s, ansi: false }]) {
    if (part.ansi) {
      out += part.t;
      continue;
    }
    for (const ch of part.t) {
      const cw = charWidth(ch);
      if (w + cw > limit) {
        out += "…";
        seen += 1;
        return out + (colorEnabled ? RESET : "");
      }
      out += ch;
      w += cw;
    }
  }
  return out;
}

function splitAnsi(s) {
  const parts = [];
  let last = 0;
  let m;
  ANSI_RE.lastIndex = 0;
  while ((m = ANSI_RE.exec(s)) !== null) {
    if (m.index > last) parts.push({ t: s.slice(last, m.index), ansi: false });
    parts.push({ t: m[0], ansi: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push({ t: s.slice(last), ansi: false });
  return parts;
}

/**
 * Bungkus teks polos (tanpa ANSI) menjadi baris-baris <= width.
 * Kata tidak dipecah selama muat; kata yang lebih panjang dari width dipotong paksa.
 */
export function wrapPlain(text, width) {
  const max = Math.max(10, width);
  const out = [];
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    if (rawLine === "") {
      out.push("");
      continue;
    }
    let line = "";
    let w = 0;
    for (const word of rawLine.split(/(\s+)/)) {
      if (word === "") continue;
      const isSpace = /^\s+$/.test(word);
      const words = [];
      let ww = visWidth(word);
      if (ww > max) {
        // potong paksa kata yang kepanjangan
        let chunk = "";
        let cw = 0;
        for (const ch of word) {
          const k = charWidth(ch);
          if (cw + k > max) {
            words.push(chunk);
            chunk = "";
            cw = 0;
          }
          chunk += ch;
          cw += k;
        }
        if (chunk) words.push(chunk);
      } else {
        words.push(word);
      }
      for (const wd of words) {
        const wdW = visWidth(wd);
        void ww;
        if (w === 0 && isSpace) continue;
        if (w + wdW > max && w > 0) {
          out.push(line.replace(/\s+$/, ""));
          line = isSpace ? "" : wd;
          w = isSpace ? 0 : wdW;
        } else {
          line += wd;
          w += wdW;
        }
      }
    }
    out.push(line.replace(/\s+$/, ""));
  }
  return out;
}

export function padRight(s, width) {
  const w = visWidth(s);
  return w >= width ? truncate(s, width) : s + " ".repeat(width - w);
}

/** Pengganti console.log untuk mode plain (non-TTY). */
export function plainLine(kind, text) {
  const prefix = {
    user: "›",
    thought: "·",
    run: "✓",
    error: "!",
    info: "·",
  }[kind];
  return prefix ? `${prefix} ${text}` : text;
}
