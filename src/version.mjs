// Versi CLI + aturan wajib-update. Server menolak daftar model kalau versi CLI di bawah rilis.
export const CLI_VERSION = "1.7.0";
export const UPDATE_COMMAND = "vkagent-ai update";

/** "1.10.0" > "1.9.0" — bandingkan per angka, bukan string. */
export function compareVersions(a, b) {
  const parse = (v) => {
    const m = String(v || "").trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

/**
 * Pesan baku saat CLI ketinggalan versi: model di web tidak bisa diakses sebelum update.
 * @param {{current?: string, min?: string, updateCommand?: string}} opts
 */
export function outdatedMessage({ current = CLI_VERSION, min = "", updateCommand = UPDATE_COMMAND } = {}) {
  const versi = min ? ` (terpasang v${current}, terbaru v${min})` : ` (terpasang v${current})`;
  return `Update tersedia — silakan perbarui vkagent-cli pada device Anda${versi}. Jalankan: ${updateCommand}`;
}

export const OUTDATED_CODE = "cli_outdated";
