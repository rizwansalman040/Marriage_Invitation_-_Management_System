import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The backend's CORS_ORIGINS defaults to http://localhost:5173, so the dev
// server must keep this exact port.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    ...(mode === 'local-api' ? {
      proxy: { '/api': { target: 'http://localhost:5000', cookieDomainRewrite: '', changeOrigin: true } },
    } : {}),
  },
  preview: { port: 4173 },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
}));
