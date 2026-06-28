import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@vladmandic/face-api': path.resolve(
        __dirname,
        'node_modules/@vladmandic/face-api/dist/face-api.esm.js'
      ),
    },
  },
  optimizeDeps: {
    include: ['@vladmandic/face-api'],
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})