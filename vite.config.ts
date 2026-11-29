import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:5181', '/files': 'http://127.0.0.1:5181', '/thumbs': 'http://127.0.0.1:5181' },
  },
  build: { outDir: '../dist', emptyOutDir: true },
})
