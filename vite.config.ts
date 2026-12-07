import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The SPA is served by Fastify in production; in dev, only the API prefixes are
// proxied to it — /admin and /play themselves stay client-side routes served
// by Vite.
const apiProxy = {
  '/api': 'http://localhost:3000',
  '/admin/login': 'http://localhost:3000',
  '/admin/quizzes': 'http://localhost:3000',
  '/media': 'http://localhost:3000',
  '/health': 'http://localhost:3000',
};

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist/web' },
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
});
