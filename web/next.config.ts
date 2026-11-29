import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(process.cwd()),
  },

  async rewrites() {
    return [
      {
        source: "/api/music/:path*",
        destination: "http://127.0.0.1:3001/music/:path*",
      },
      {
        source: "/api/auth/:path*",
        destination: "http://127.0.0.1:3001/auth/:path*",
      },
    ];
  },
};

export default nextConfig;
