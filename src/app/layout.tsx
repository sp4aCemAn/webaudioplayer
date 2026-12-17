import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "wgpu mandelbulb",
  description:
    "A rotating Mandelbulb fractal raymarched with signed distance functions in WebGPU, rendered with wgpu and compiled to WebAssembly.",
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
