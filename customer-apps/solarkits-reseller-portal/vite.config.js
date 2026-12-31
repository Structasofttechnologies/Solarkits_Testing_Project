import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import tailwindcss from '@tailwindcss/vite'
import path from "path";

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5178,
    host: true,
    strictPort: true,
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'framer-motion',
      'react-icons/fi',
      'axios'
    ],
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
          if (/\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(norm)) {
            return 'vendor-react';
          }
          if (/\/node_modules\/(framer-motion|motion-dom|motion-utils|@headlessui\/react)\//.test(norm)) {
            return 'vendor-ui';
          }
          if (/\/node_modules\/(d3-|topojson-client)\//.test(norm)) {
            return 'vendor-charts';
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
