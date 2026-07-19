import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'client',
  publicDir: 'public',
  define: {
    __APP_VERSION__: JSON.stringify('1.4.0')
  },
  server: {
    port: Number(process.env.VITE_PORT || 5173),
    strictPort: true,
    proxy: {
      '/api': process.env.VITE_API_PROXY || 'http://127.0.0.1:3847',
      '/output': process.env.VITE_API_PROXY || 'http://127.0.0.1:3847',
      '/thumbnails': process.env.VITE_API_PROXY || 'http://127.0.0.1:3847'
    }
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true
  }
});
