import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [react()],
  server: {
    port: 5179,
    host: true,
    strictPort: true,
    open: false,
  },
  build: {
    target: 'es2018',
    cssTarget: 'chrome87',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (!norm.includes('/node_modules/')) return undefined;
          if (/\/node_modules\/(react|react-dom|react-router|react-router-dom|react-redux|@reduxjs\/toolkit|scheduler)\//.test(norm)) {
            return 'vendor-react';
          }
          if (/\/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(norm)) {
            return 'vendor-motion';
          }
          if (/\/node_modules\/(react-icons)\//.test(norm)) {
            return 'vendor-icons';
          }
          if (/\/node_modules\/(react-virtualized|react-window)\//.test(norm)) {
            return 'vendor-list';
          }
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
