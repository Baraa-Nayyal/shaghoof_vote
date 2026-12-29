import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  basePath: "/shaghoof_vote",
  images: {
    unoptimized: true,
  },
};

export default nextConfig;