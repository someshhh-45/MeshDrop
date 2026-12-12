import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  server: {
    strictPort: true,
    fs: {deny: ['**/.env', '**/.env.*', '**/*.{crt,pem,key,db,jks,p12,keystore}', '**/.git/**', '**/.meshdrop/**']},
  },
  preview: {strictPort: true},
  plugins: [react()],
  css: {
    postcss: {
      plugins: [],
    },
  },
})
