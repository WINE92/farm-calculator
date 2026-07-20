import type { NextConfig } from "next"

const isDesktopBuild = process.env.DESKTOP_BUILD === "1"

const nextConfig: NextConfig = {
  reactStrictMode: true,
  ...(isDesktopBuild
    ? {
        output: "export" as const,
        images: { unoptimized: true },
        trailingSlash: true,
        assetPrefix: "./",
      }
    : {}),
}

export default nextConfig
