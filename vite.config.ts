import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import paperPlugin from './server/vite-paper.mjs'
import updaterPlugin from './server/updater.mjs'

export default defineConfig({
  plugins: [react(), paperPlugin(), updaterPlugin()],
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true
  }
})
