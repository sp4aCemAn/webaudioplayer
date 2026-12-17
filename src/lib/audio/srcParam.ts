/** Pure validation for the `src` query parameter. No React/DOM/network (runs under node --test). */

export const SRC_HOSTS: readonly string[] = ["sp4aceman.com", "sp4aceman.github.io"];
export const SRC_EXTENSIONS: readonly string[] = [".mp3", ".m4a", ".ogg", ".wav", ".flac"];
export const MAX_SRC_LENGTH = 2048;

export type SrcValidation = { ok: true; url: string } | { ok: false; reason: string };

const INVALID_CHARS = /[\\\x00-\x1f\x7f ]/;

/** Validate a raw `src` query value; returns the normalized href or a short rejection reason. */
export function validateSrcParam(raw: string | null | undefined): SrcValidation {
  if (raw == null || raw.trim() === "") return { ok: false, reason: "no src" };
  if (raw.length > MAX_SRC_LENGTH) return { ok: false, reason: "src too long" };
  if (INVALID_CHARS.test(raw)) return { ok: false, reason: "invalid characters" };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "not a URL" };
  }

  if (url.protocol !== "https:") return { ok: false, reason: "must be https" };
  if (url.username !== "" || url.password !== "") {
    return { ok: false, reason: "credentials not allowed" };
  }
  if (url.port !== "") return { ok: false, reason: "explicit port not allowed" };

  const hostname = url.hostname.toLowerCase();
  if (!SRC_HOSTS.includes(hostname)) return { ok: false, reason: "host not allowed" };

  const pathname = url.pathname.toLowerCase();
  if (!SRC_EXTENSIONS.some((ext) => pathname.endsWith(ext))) {
    return { ok: false, reason: "extension not allowed" };
  }

  return { ok: true, url: url.href };
}
