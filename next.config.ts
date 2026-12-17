import path from "node:path";
import type { NextConfig } from "next";

// GitHub Pages project sites live under a subpath (for example `/wgpu-game`);
// Next needs `basePath` for its own asset URLs, and the client reads the same
// env var when it loads the wasm files. Strip trailing slashes so the prefix is
// never doubled.
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  output: "export",
  ...(basePath ? { basePath } : {}),
  images: {
    unoptimized: true,
  },
  trailingSlash: true,
  turbopack: {
    root: path.resolve(process.cwd()),
  },
};

export default nextConfig;
