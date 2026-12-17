// STUB: replaced by the playlist-intake workstream.
export function AddFilesButton({
  className,
  label = "Add files",
  variant = "default",
}: {
  className?: string;
  label?: string;
  variant?: "default" | "primary";
}) {
  return (
    <button type="button" className={`add-files-button ${className ?? ""}`.trim()} data-variant={variant}>
      {label}
    </button>
  );
}
