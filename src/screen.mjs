/**
 * Penggambar layar vkagent-cli.
 *
 * Mode bawaan `inline`: TUI digambar di layar UTAMA (tanpa alternate screen `?1049h`).
 * Alternate screen adalah penyebab layar hitam yang dilaporkan: begitu terminal
 * keluar dari buffer itu (klik/fokus di terminal web, scroll, sesi SSH putus, resize),
 * yang terlihat hanya layar kosong — seluruh isi TUI ikut hilang.
 *
 * Mode `alt` hanya dipakai kalau diminta eksplisit (--alt-screen / VKAGENT_CLI_ALT_SCREEN=1).
 */

export function screenMode({ flags = {}, env = process.env } = {}) {
  if (flags["alt-screen"] === true || env.VKAGENT_CLI_ALT_SCREEN === "1") return "alt";
  return "inline";
}

/**
 * Blok TUI dihapus saat keluar (layar + riwayat perintah sebelumnya di terminal TIDAK
 * disentuh). `--keep-screen` mematikannya sehingga transcript tetap terlihat.
 */
export function clearOnExit({ env = process.env } = {}) {
  return env.VKAGENT_CLI_KEEP_SCREEN !== "1";
}

/**
 * @param {NodeJS.WriteStream|{write:(s:string)=>void}} out
 * @param {"inline"|"alt"} mode
 * @param {{clearOnExit?: boolean}} [opts]
 */
export function createScreen(out = process.stdout, mode = screenMode(), opts = {}) {
  const wipeOnExit = opts.clearOnExit !== false;
  let drawn = 0;
  let started = false;

  const write = (s) => {
    try {
      out.write(s);
      return true;
    } catch {
      return false;
    }
  };

  return {
    mode,
    get drawnLines() {
      return drawn;
    },

    start() {
      if (started) return;
      started = true;
      if (mode === "alt") write("\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H");
      else write("\x1b[?25l"); // kursor asli disembunyikan: TUI menggambar kursor blok sendiri
    },

    /** Gambar `lines` sebagai satu blok yang menimpa blok sebelumnya (tanpa menggulir layar). */
    draw(lines) {
      if (!lines || !lines.length) return;
      if (mode === "alt") {
        write("\x1b[H" + lines.join("\r\n"));
        drawn = lines.length;
        return;
      }
      let buf = drawn > 0 ? `\x1b[${drawn - 1}A` : "";
      buf += "\r";
      for (let i = 0; i < lines.length; i += 1) {
        buf += `\x1b[2K${lines[i]}`;
        if (i < lines.length - 1) buf += "\r\n";
      }
      write(buf);
      drawn = lines.length;
    },

    /** Hapus blok yang sedang digambar dan kembalikan kursor ke baris paling atas blok. */
    clear() {
      if (!drawn) return;
      if (mode === "alt") {
        write("\x1b[2J\x1b[H");
        drawn = 0;
        return;
      }
      const n = drawn;
      let buf = `\x1b[${n - 1}A\r`;
      for (let i = 0; i < n; i += 1) {
        buf += "\x1b[2K";
        if (i < n - 1) buf += "\r\n";
      }
      buf += `\r\x1b[${n - 1}A`;
      write(buf);
      drawn = 0;
    },

    /** Terminal di-resize: posisi blok tidak lagi bisa dihitung, mulai ulang dari layar bersih. */
    reset() {
      if (mode === "alt") {
        write("\x1b[2J\x1b[H");
      } else {
        write("\x1b[2J\x1b[H");
      }
      drawn = 0;
    },

    stop() {
      if (mode === "alt") {
        // Keluar dari layar alternatif otomatis mengembalikan isi terminal sebelumnya.
        write("\x1b[0m\x1b[?25h\x1b[2J\x1b[H\x1b[?1049l");
      } else if (wipeOnExit) {
        // Hapus HANYA blok milik TUI di tempatnya (tanpa 2J/3J): riwayat perintah dan
        // output sebelumnya di terminal ini tetap terlihat, kursor kembali ke baris atas blok.
        write("\x1b[0m\x1b[?25h");
        this.clear();
      } else {
        // --keep-screen: isi transcript tetap terlihat di layar; hanya kursor dikembalikan.
        write(`\x1b[0m\x1b[?25h`);
        if (drawn) write(`\x1b[${Math.max(0, drawn - 1)}B\r\n`);
      }
      started = false;
      drawn = 0;
    },
  };
}

/** Tulis pemulihan mentah (dipakai saat panic/fallback ke mode baris-per-baris). */
export function rawRestore(out = process.stdout) {
  try {
    out.write("\x1b[0m\x1b[?25h\x1b[?1049l\r\n");
  } catch {
    /* terminal sudah tidak bisa ditulis */
  }
}
