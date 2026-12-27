/**
 * Penjaga terminal untuk TUI & loading screen vkagent-cli.
 *
 * Layar alternatif (`\x1b[?1049h`) + kursor tersembunyi (`\x1b[?25l`) yang tidak
 * pernah ditutup membuat terminal tampak hitam total tanpa prompt. Karena itu
 * setiap jalur keluar (error, Ctrl+C, SIGTERM, SIGHUP, proses dimatikan) wajib
 * memulihkan layar lewat `leaveScreen()`.
 *
 * Sejak 1.2.2 mode bawaan adalah `inline`: layar alternatif tidak dipakai sama
 * sekali, jadi tidak ada buffer tersembunyi yang bisa "hilang" saat terminal
 * diklik, di-scroll, atau tersambung ulang.
 */

export const SEQUENCE = {
  enter: "\x1b[?1049h",
  hideCursor: "\x1b[?25l",
  clear: "\x1b[2J\x1b[H",
  showCursor: "\x1b[?25h",
  leave: "\x1b[?1049l",
  reset: "\x1b[0m",
};

let mode = "inline";
let active = false;

/** Pilih mode layar: `alt` (layar alternatif) atau `inline` (layar utama, bawaan). */
export function setScreenMode(next) {
  mode = next === "alt" ? "alt" : "inline";
}

export function getScreenMode() {
  return mode;
}

/** Masuk mode layar (sekali saja). Di mode inline hanya kursor yang disembunyikan. */
export function enterScreen(out = process.stdout) {
  if (active) return;
  active = true;
  if (mode === "alt") out.write(`${SEQUENCE.enter}${SEQUENCE.hideCursor}${SEQUENCE.clear}`);
  else out.write(SEQUENCE.hideCursor);
}

/** Kembalikan terminal ke keadaan normal. Aman dipanggil berulang. */
export function leaveScreen(out = process.stdout) {
  if (!active) {
    out.write(SEQUENCE.showCursor);
    return;
  }
  active = false;
  if (mode === "alt") out.write(`${SEQUENCE.reset}${SEQUENCE.showCursor}${SEQUENCE.leave}`);
  else out.write(`${SEQUENCE.reset}${SEQUENCE.showCursor}`);
}

/** Apakah layar sedang dikelola. */
export function screenActive() {
  return active;
}

/** Apakah mode layar alternatif aktif. */
export function alternateScreen() {
  return mode === "alt";
}

/**
 * Pasang jaring pengaman: kalau proses berhenti lewat jalur mana pun, kursor
 * ditampilkan lagi dan (di mode alt) layar alternatif ditutup.
 */
export function installTermGuard(out = process.stdout) {
  const restore = () => {
    try {
      if (alternateScreen()) {
        out.write(`${SEQUENCE.reset}${SEQUENCE.showCursor}${SEQUENCE.leave}`);
      } else {
        out.write(`${SEQUENCE.reset}${SEQUENCE.showCursor}`);
      }
    } catch {
      /* terminal sudah tidak bisa ditulis — tidak ada yang bisa dilakukan */
    }
  };
  const onSignal = (signal) => {
    restore();
    process.exit(signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129);
  };
  const onSigint = () => onSignal("SIGINT");
  const onSigterm = () => onSignal("SIGTERM");
  const onSighup = () => onSignal("SIGHUP");
  const onUncaught = (err) => {
    restore();
    try {
      process.stderr.write(`\nvkagent-cli berhenti: ${err && err.stack ? err.stack : err}\n`);
    } catch {
      /* diabaikan */
    }
    process.exit(1);
  };

  process.on("exit", restore);
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigterm);
  process.on("SIGHUP", onSighup);
  process.on("uncaughtException", onUncaught);

  return function dispose() {
    process.removeListener("exit", restore);
    process.removeListener("SIGINT", onSigint);
    process.removeListener("SIGTERM", onSigterm);
    process.removeListener("SIGHUP", onSighup);
    process.removeListener("uncaughtException", onUncaught);
  };
}
