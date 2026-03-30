import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'export',
  // Required as you are deploying to username.github.io/Vibe-Wire
  basePath: '/Vibe-Wire',
  assetPrefix: '/Vibe-Wire/',
  images: { unoptimized: true }
};

export default nextConfig;
