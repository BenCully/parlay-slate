import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// Same public suffixes as isTunnelHost in server/app.ts. A leading dot allows that host and its subdomains.
const tunnelHosts = ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.io', '.ngrok.dev'];

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: fileURLToPath(new URL('./public', import.meta.url)),
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    allowedHosts: tunnelHosts,
    proxy: {
      '/api': {
        target: process.env.PARLAY_API_ORIGIN ?? 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
      '/auth': {
        target: process.env.PARLAY_API_ORIGIN ?? 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: fileURLToPath(new URL('../build/web', import.meta.url)),
    emptyOutDir: true,
  },
});
