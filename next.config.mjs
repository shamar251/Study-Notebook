/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Production builds use their own folder so they never collide with a running `next dev`.
  distDir: process.env.NODE_ENV === 'production' ? '.next-build' : '.next',
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
}

// Only apply these settings when building for production (Electron)
if (process.env.NODE_ENV === 'production') {
  nextConfig.output = 'export';
  nextConfig.assetPrefix = '/';
}

export default nextConfig
