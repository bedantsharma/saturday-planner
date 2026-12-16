import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@a2ui/react", "@a2ui/web_core", "@a2ui/markdown-it"],
};

export default nextConfig;
