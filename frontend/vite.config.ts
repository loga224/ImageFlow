import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Production: `npm run build` -> dist/, served same-origin by the Spring backend (no dev server needed).
// Development only: the dev server proxies API, gateway and viewer to the backend so cookies stay same-origin.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 600 },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8080', '/dicom-web': 'http://127.0.0.1:8080', '/ohif': 'http://127.0.0.1:8080' }
  },
  test: { environment: 'jsdom', globals: false }
});
