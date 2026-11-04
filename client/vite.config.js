import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],

  server: {
    port: 5155,
    // Assessment questions live in ../shared (also used by the server); allow Vite to serve them.
    fs: { allow: ['..'] },
    // Only set on the live server (e.g. VITE_HMR_HOST=lead.grstudyabroad.com); local dev uses Vite's default.
    hmr: process.env.VITE_HMR_HOST
      ? { protocol: 'wss', host: process.env.VITE_HMR_HOST, clientPort: 443 }
      : undefined,
    allowedHosts: [
      'lead.grstudyabroad.com'
    ],
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
  
});
