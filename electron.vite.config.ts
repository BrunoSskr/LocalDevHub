import { defineConfig } from 'electron-vite'
import { resolve } from 'path'
import react from '@vitejs/plugin-react'

const r = (...p: string[]) => resolve(__dirname, ...p)

export default defineConfig({
  main: {
    // No externalizeDepsPlugin: npm packages (e.g. chokidar v5 ESM) are bundled
    // into CJS by Rollup, matching the default electron-vite behavior.
  },
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@': r('src'),
      },
    },
    plugins: [react()],
    build: {
      // DEVHUB_PROFILE_BUILD=1 keeps component/function names readable so the
      // render-profiler acceptance check (audit/demo-profiler-guard.mjs) can
      // report which components re-rendered. Normal builds stay minified.
      minify: process.env.DEVHUB_PROFILE_BUILD ? false : ('esbuild' as const),
      rollupOptions: {
        input: {
          main: r('src/renderer/index.html'),
          overlay: r('src/renderer/overlay.html'),
        },
      },
    },
  },
})
