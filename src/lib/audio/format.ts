/** Pure time formatting helpers. No runtime imports (runs under node --test). */

/** Format seconds as `m:ss`, or `h:mm:ss` above one hour. Invalid values -> "0:00". */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const ss = secs < 10 ? `0${secs}` : `${secs}`;
  if (hours > 0) {
    const mm = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${mm}:${ss}`;
  }
  return `${minutes}:${ss}`;
}
