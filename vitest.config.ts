import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The shared tsconfig sets jsx:"preserve" (electron-vite handles JSX in
  // the app build); override here so UI tests can import .tsx components.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    // Run in a real Node process so better-sqlite3 native addon resolves.
    pool: 'forks',
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      'electron/**/*.test.ts',
    ],
    // No browser/jsdom — these are pure Node/logic tests.
    environment: 'node',
  },
})
