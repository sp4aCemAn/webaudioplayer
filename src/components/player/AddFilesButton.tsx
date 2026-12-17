"use client";

import { useRef, type ChangeEvent } from "react";

import { getAudioEngine } from "@/lib/audio/engine";

import { addFilesWithFeedback } from "./addFiles";
import { Icon } from "./icons";
import "./AddFilesButton.css";

export const AUDIO_ACCEPT =
  "audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.webm,.flac";

export function AddFilesButton({
  className,
  label = "Add files",
  variant = "default",
}: {
  className?: string;
  label?: string;
  variant?: "default" | "primary";
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleClick = () => {
    inputRef.current?.click();
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const files = input.files;
    if (files && files.length > 0) {
      addFilesWithFeedback(getAudioEngine(), files);
    }
    // Reset so choosing the same file again fires `change`.
    input.value = "";
  };

  const classes = [
    "wmp-btn",
    variant === "primary" ? "wmp-btn--primary" : "",
    "add-files-button",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <button
        type="button"
        className={classes}
        onClick={(event) => {
          event.stopPropagation();
          handleClick();
        }}
      >
        <Icon name="add" size={13} className="add-files-button__icon" />
        <span>{label}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={AUDIO_ACCEPT}
        className="add-files-button__input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleChange}
      />
    </>
  );
}
