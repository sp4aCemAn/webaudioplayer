/** Fetch a remote audio URL into a File for the local file-intake path. */

const MAX_SRC_BYTES = 50 * 1024 * 1024;

function isAudioContentType(header: string | null): boolean {
  if (!header) return false;
  const type = header.split(";")[0].trim().toLowerCase();
  return type.startsWith("audio/") || type === "application/octet-stream";
}

function nameFromUrl(raw: string): string {
  try {
    const segment = new URL(raw).pathname.split("/").filter(Boolean).pop();
    if (!segment) return "song";
    try {
      return decodeURIComponent(segment) || "song";
    } catch {
      return segment;
    }
  } catch {
    return "song";
  }
}

export async function fetchSongFile(url: string, signal?: AbortSignal): Promise<File> {
  const response = await fetch(url, {
    mode: "cors",
    credentials: "omit",
    redirect: "error",
    signal,
  });

  if (!response.ok) {
    throw new Error(`request failed with status ${response.status}`);
  }

  if (!isAudioContentType(response.headers.get("content-type"))) {
    throw new Error("not audio");
  }

  const contentLength = response.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > MAX_SRC_BYTES) {
      throw new Error("too large");
    }
  }

  const blob = await response.blob();
  if (blob.size > MAX_SRC_BYTES) {
    throw new Error("too large");
  }

  const name = nameFromUrl(url);
  return new File([blob], name, { type: blob.type || "audio/mpeg" });
}
