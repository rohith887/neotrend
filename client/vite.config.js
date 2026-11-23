import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const CLIENT_ROOT = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],

  server: {
    port: 5155,
    // Only set on the live server (e.g. VITE_HMR_HOST=lead.grstudyabroad.com); local dev uses Vite's default.
    hmr: process.env.VITE_HMR_HOST
      ? { protocol: 'wss', host: process.env.VITE_HMR_HOST, clientPort: 443 }
      : undefined,
    // Comma-separated, e.g. VITE_ALLOWED_HOSTS=lead.example.com. Unset: Vite's default (localhost only).
    allowedHosts: process.env.VITE_ALLOWED_HOSTS
      ? process.env.VITE_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
      : undefined,
    // The dev server may only serve files from the client folder (/@fs/ outside it -> 403).
    fs: { allow: [CLIENT_ROOT] },
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
  
});
