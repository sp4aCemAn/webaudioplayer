"use client";

import { useEffect, useRef, useState } from "react";

function hasFiles(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  const types = dataTransfer.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i += 1) {
    if (types[i] === "Files") return true;
  }
  return false;
}

export function useDragAndDrop(
  onFiles: (files: FileList | readonly File[]) => void,
): boolean {
  const [dragging, setDragging] = useState(false);
  const onFilesRef = useRef(onFiles);
  const depthRef = useRef(0);

  useEffect(() => {
    onFilesRef.current = onFiles;
  }, [onFiles]);

  useEffect(() => {
    const reset = () => {
      if (depthRef.current === 0) return;
      depthRef.current = 0;
      setDragging(false);
    };

    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      depthRef.current += 1;
      if (depthRef.current === 1) setDragging(true);
    };

    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      if (depthRef.current === 0) {
        depthRef.current = 1;
        setDragging(true);
      }
    };

    const handleDragLeave = (event: DragEvent) => {
      if (depthRef.current === 0) return;
      if (event.relatedTarget === null) {
        reset();
        return;
      }
      event.preventDefault();
      depthRef.current = Math.max(0, depthRef.current - 1);
      if (depthRef.current === 0) setDragging(false);
    };

    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event.dataTransfer) && depthRef.current === 0) return;
      // Always prevent default on drops so the browser never navigates away.
      event.preventDefault();
      const wasDragging = depthRef.current > 0;
      depthRef.current = 0;
      if (wasDragging) setDragging(false);
      const files = event.dataTransfer?.files;
      if (files && files.length > 0) {
        onFilesRef.current(files);
      }
    };

    const handleDragEnd = () => reset();
    const handleBlur = () => reset();

    window.addEventListener("dragenter", handleDragEnter, true);
    window.addEventListener("dragover", handleDragOver, true);
    window.addEventListener("dragleave", handleDragLeave, true);
    window.addEventListener("drop", handleDrop, true);
    window.addEventListener("dragend", handleDragEnd, true);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.removeEventListener("dragenter", handleDragEnter, true);
      window.removeEventListener("dragover", handleDragOver, true);
      window.removeEventListener("dragleave", handleDragLeave, true);
      window.removeEventListener("drop", handleDrop, true);
      window.removeEventListener("dragend", handleDragEnd, true);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  return dragging;
}
