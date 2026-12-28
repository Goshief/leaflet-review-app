/** Resolve the official Penny viewer's date-named PDF (including seasonal issue suffixes). */
export function pennyPdfSource(raw: string): string {
  const url = new URL(raw);
  if (url.origin !== "https://files.rewe.co.at" || url.username || url.password)
    throw new Error("Unsupported edition");
  const match = /^\/PennyIntLeaflet\/CZ\/(\d{2}_\d{2}_20\d{2})_[a-z0-9]+(?:[_-][a-z0-9]+)*\/?$/i.exec(url.pathname);
  if (!match) throw new Error("Unsupported edition");
  return url.origin + url.pathname.replace(/\/$/, "") + "/files/assets/common/downloads/" + match[1] + ".pdf";
}
