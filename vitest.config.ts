import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
    // the dense sweeps (the clouds' parting, the cloud blend) take 1-2 s alone and time out at the default 5 s with
    // every worker busy
    testTimeout: 20_000,
  },
});
