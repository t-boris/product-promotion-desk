import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      // The second entry is the MCP server an AI engine starts for a mission (src/mcp-shim); it needs nothing but Node.
      rollupOptions: { input: { index: resolve('src/main/index.ts'), 'mcp-shim': resolve('src/mcp-shim/index.ts') } }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        // The second script is the unseen page that decodes sound for transcription (src/main/sound-decoder.ts).
        input: { index: resolve('src/preload/index.ts'), sound: resolve('src/preload/sound.ts') },
        // The preload script runs in a sandboxed renderer, which only loads CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react()],
    build: {
      rollupOptions: { input: { index: resolve('src/renderer/index.html') } }
    }
  }
})
