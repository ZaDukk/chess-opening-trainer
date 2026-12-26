import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Relative base so the build works under a GitHub Pages sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { include: ['src/**/*.test.{ts,tsx}'], environment: 'node' },
});
