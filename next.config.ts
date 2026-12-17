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
  // Dev-only resources (/_next/* chunks, HMR, error overlay) are blocked unless
  // the host used in the browser is allowlisted. Next already allows
  // localhost, **.localhost and the server hostname; add loopback IPs and
  // mDNS names so http://127.0.0.1:3000 and http://<machine>.local:3000 work.
  allowedDevOrigins: ["127.0.0.1", "0.0.0.0", "**.local"],
};

export default nextConfig;
