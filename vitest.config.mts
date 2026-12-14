import { defineConfig } from 'vitest/config'

export default defineConfig({
  // UI tests use React's automatic JSX runtime, like the app.
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    // Components under test speak English, through the same dictionaries as the app.
    setupFiles: ['tests/setup-i18n.ts'],
    passWithNoTests: true
  }
})
