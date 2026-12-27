/**
 * Penjaga terminal untuk TUI & loading screen vkagent-cli.
 *
 * Layar alternatif (`\x1b[?1049h`) + kursor tersembunyi (`\x1b[?25l`) yang tidak
 * pernah ditutup membuat terminal tampak hitam total tanpa prompt. Karena itu
 * setiap jalur keluar (error, Ctrl+C, SIGTERM, SIGHUP, proses dimatikan) wajib
 * memulihkan layar lewat `leaveScreen()`.
 */

export const SEQUENCE = {
  enter: "\x1b[?1049h",
  hideCursor: "\x1b[?25l",
  clear: "\x1b[2J\x1b[H",
  showCursor: "\x1b[?25h",
  leave: "\x1b[?1049l",
  reset: "\x1b[0m",
};

let active = false;

/** Masuk layar alternatif (sekali saja). */
export function enterScreen(out = process.stdout) {
  if (active) return;
  active = true;
  out.write(`${SEQUENCE.enter}${SEQUENCE.hideCursor}${SEQUENCE.clear}`);
}

/** Kembali ke layar utama + tampilkan kursor. Aman dipanggil berulang. */
export function leaveScreen(out = process.stdout) {
  if (!active) {
    out.write(SEQUENCE.showCursor);
    return;
  }
  active = false;
  out.write(`${SEQUENCE.reset}${SEQUENCE.showCursor}${SEQUENCE.leave}`);
}

/** Apakah layar alternatif sedang aktif. */
export function screenActive() {
  return active;
}

/**
 * Pasang jaring pengaman: kalau proses berhenti lewat jalur mana pun, layar
 * alternatif ditutup dan kursor ditampilkan lagi. Mengembalikan fungsi pelepas.
 */
export function installTermGuard(out = process.stdout) {
  const restore = () => {
    if (!active) return;
    try {
      leaveScreen(out);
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
