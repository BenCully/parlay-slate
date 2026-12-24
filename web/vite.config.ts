import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Dev/demo only. A production build leaves index.html alone; the server injects the tag. */
function telemetryMetaPlugin(): Plugin {
  return {
    name: 'parlay-telemetry-meta',
    apply: 'serve',
    transformIndexHtml(html) {
      if (
        process.env.PARLAY_OFFLINE === '1' ||
        process.env.PARLAY_E2E === '1' ||
        process.env.PARLAY_ENGINE === 'fake'
      ) {
        return html;
      }
      const dsn = process.env.VITE_BUGSINK_DSN?.trim();
      const url = process.env.VITE_UMAMI_URL?.trim();
      if (!dsn && !url) return html;
      if (html.includes('name="parlay-telemetry"')) return html;
      return html.replace('</head>', '    <meta name="parlay-telemetry" content="on" />\n  </head>');
    },
  };
}

// Same public suffixes as isTunnelHost in server/app.ts. A leading dot allows that host and its subdomains.
const tunnelHosts = ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.io', '.ngrok.dev'];

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: fileURLToPath(new URL('./public', import.meta.url)),
  plugins: [react(), telemetryMetaPlugin()],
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
