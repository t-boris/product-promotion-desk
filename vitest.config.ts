import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'cloud/**/*.test.ts'],
    exclude: ['src/renderer/**'],
    testTimeout: 15000
  }
})
