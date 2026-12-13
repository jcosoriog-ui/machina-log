import { defineConfig } from 'vitest/config';

// base './' deja el build servible desde cualquier subruta (GitHub Pages, Cloudflare Pages, etc.).
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
