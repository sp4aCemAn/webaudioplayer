/** Pure file classification, naming and de-duplication helpers. */

export const AUDIO_EXTENSIONS: ReadonlySet<string> = new Set([
  "mp3",
  "m4a",
  "aac",
  "ogg",
  "oga",
  "opus",
  "wav",
  "webm",
  "flac",
]);

export type ClassifyResult = { ok: true } | { ok: false; reason: string };

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot < 0 || dot === filename.length - 1) return "";
  return filename.slice(dot + 1).toLowerCase();
}

function isUnknownType(type: string): boolean {
  return type === "" || type === "application/octet-stream";
}

/** Validate a dropped/picked file against MIME support or the extension allow-list. */
export function classifyAudioFile(file: File, canPlay: (mime: string) => string): ClassifyResult {
  const rawType = file.type ?? "";
  const type = rawType.trim().toLowerCase();
  const ext = extensionOf(file.name);

  if (type.startsWith("audio/")) {
    if (canPlay(rawType) !== "") return { ok: true };
    return { ok: false, reason: "not supported by this browser" };
  }

  if (isUnknownType(type) && AUDIO_EXTENSIONS.has(ext)) {
    return { ok: true };
  }

  return { ok: false, reason: "not an audio file" };
}

function stripExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot <= 0) return filename;
  return filename.slice(0, dot);
}

function stripTrackNumber(value: string): string {
  return value.replace(/^\d{1,2}(?:\s+|[._]\s*|-\s+)+/, "").trim();
}

/** Derive title/artist from a filename: "Artist - Title.mp3", "01 Song.mp3", ... */
export function parseTrackName(filename: string): { title: string; artist: string | null } {
  const base = stripExtension(filename).trim();
  const separator = base.indexOf(" - ");

  if (separator >= 0) {
    const rawArtist = base.slice(0, separator).trim();
    const rawTitle = base.slice(separator + 3).trim();
    const artist = stripTrackNumber(rawArtist);
    const title = stripTrackNumber(rawTitle);
    return {
      title: title || rawTitle || rawArtist || base,
      artist: artist.length > 0 ? artist : null,
    };
  }

  const title = stripTrackNumber(base);
  return { title: title || base, artist: null };
}

/** Stable key used to de-duplicate files already in the playlist. */
export function fileKey(file: File): string {
  return `${file.name}|${file.size}|${file.lastModified}`;
}
