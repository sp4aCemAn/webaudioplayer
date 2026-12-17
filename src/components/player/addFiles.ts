// STUB: replaced by the playlist-intake workstream.
import type { AudioEngine } from "@/lib/audio/types";

export function addFilesWithFeedback(
  engine: AudioEngine,
  files: FileList | readonly File[],
): void {
  engine.addFiles(files);
}
