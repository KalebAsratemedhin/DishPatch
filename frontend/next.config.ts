import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Self-contained server for the Docker image; trace files from the monorepo root.
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '..'),
  // The shared UI package ships TypeScript source.
  transpilePackages: ['@dishpatch/ui'],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: path.join(__dirname, '..'),
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
