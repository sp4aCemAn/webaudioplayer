import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "wgpu game",
  description: "Next.js canvas shell for a wgpu game.",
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
