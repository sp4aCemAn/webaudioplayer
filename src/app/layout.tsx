import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Media Player — local audio player with WebGPU visualizers",
  description:
    "Play local audio files with audio-reactive WebGPU visualizers — Mandelbulb, Warp Tunnel, Neon Plasma and Julia. Files never leave this device.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
