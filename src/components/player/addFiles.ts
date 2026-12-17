import type { AudioEngine, SkippedFile } from "@/lib/audio/types";

import { pushToast } from "./toastStore";

const MAX_SKIPPED_LISTED = 3;

function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

function formatSkipped(skipped: readonly SkippedFile[]): string {
  const listed = skipped.slice(0, MAX_SKIPPED_LISTED).map((item) => `${item.name} (${item.reason})`);
  const remaining = skipped.length - listed.length;
  const summary = listed.join(", ");
  return remaining > 0 ? `${summary} and ${remaining} more` : summary;
}

export function addFilesWithFeedback(
  engine: AudioEngine,
  files: FileList | readonly File[],
): void {
  let result;
  try {
    result = engine.addFiles(files);
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : "unknown error";
    pushToast(`Couldn't add files: ${message}`, "error");
    return;
  }

  try {
    const addedCount = result.added.length;
    const skipped = result.skipped;

    if (addedCount > 0) {
      pushToast(`Added ${addedCount} ${plural(addedCount, "track", "tracks")}`, "info");
    }
    if (skipped.length > 0) {
      pushToast(
        `Skipped ${skipped.length} ${plural(skipped.length, "file", "files")}: ${formatSkipped(skipped)}`,
        "error",
      );
    }
  } catch {
    // Feedback must never break file intake.
  }
}
