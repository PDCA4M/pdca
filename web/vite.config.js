import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// The app is served from https://pdca.in/v3/, so every asset URL is prefixed with /v3/.
export default defineConfig({
  base: '/v3/',
  plugins: [react()],
  resolve: { alias: { '@shared': path.resolve(import.meta.dirname, '../shared') } },
  server: {
    fs: { allow: ['..'] },
    proxy: { '/v3/api': 'http://localhost:4000' },
  },
});
