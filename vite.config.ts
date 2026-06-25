import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { resolve } from 'path'
import { normalizePath } from 'vite'
import react from '@vitejs/plugin-react'

const root = process.cwd()

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    root: normalizePath(resolve(root, 'src/renderer')),
    resolve: {
      alias: {
        '@': normalizePath(resolve(root, 'src'))
      }
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          main: normalizePath(resolve(root, 'src/renderer/index.html')),
          overlay: normalizePath(resolve(root, 'src/renderer/overlay.html')),
        }
      }
    }
  }
})
