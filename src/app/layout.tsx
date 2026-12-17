import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "wgpu hello world",
  description:
    "A WebGPU hello-world animation rendered with wgpu and compiled to WebAssembly.",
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
