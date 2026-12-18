import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The app is served by Vercel at /admin/ as plain static files (no rewrites). Hash routing (#/pipeline) keeps it that way.
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../admin', emptyOutDir: true, sourcemap: false, target: 'es2022' },
  server: { proxy: { '/api': 'http://localhost:4010', '/fonts': 'http://localhost:4010', '/logo': 'http://localhost:4010' } },
})
